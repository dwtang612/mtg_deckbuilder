# Deckwright: architecture and conventions

The source of truth for architecture, schema, and conventions.
If code and this document disagree, fix one of them in the same change.

## What this is

A place for Magic: The Gathering players to keep their collection, follow what it is worth, see
their friends' collections and trade with them. Card data and prices come from Scryfall.

Direction (Dennis, 2026-12-23): collections, friends and trading come first (see
"Versions ahead"). The AI deck advice (Phase 3) is built but switched off on the website until later, as is
the hosted MCP server. Where it is used, Claude on the player's own API key is the only AI,
and it never invents cards: every card it names must come back from our database, and every
suggested change passes a deterministic validator.

History: the project began as a Next.js inventory tracker with photo card recognition, then
was rebuilt as this Python AI service in Dec 2026. `docs/legacy_architecture_v1.svg` shows
that retired design; nothing in it reflects the current system.

## Status

Work is planned in versions since 2026-12-24 (Dennis), the same numbers players see on the site: one
at a time, each on its own branch (`version_1.2`), reviewed and live before the next. "Versions ahead"
says what each one holds. Since 2026-12-28 a version is released once a week (Dennis): the week's
work gathers on its branch and is merged together, since merging is what publishes. Before that it was planned in phases; their numbers stay on finished work
below and in code comments, as history only.

- [x] Version 1.2, a friend's collection, 2026-12-24 (see "Friends"). Live
- [x] Version 1.2.1, private collections, 2026-12-24 (see "Friends"). Live
- [x] Version 1.2.2, friends in a window, 2026-12-24 (see "Friends"). Live
- [x] Version 1.3, trade offers, 2026-12-24 (see "Trades"). Live
- [x] Version 1.3.1, the friends window no longer reopens at every refresh, 2026-12-24. Live
- [x] Version 1.3.2, cards without a price count as from a pack, 2026-12-24 (see "Purchase prices"). Live
- [x] Version 1.3.3, imports count as from packs, and one button resets every price, 2026-12-24. Live
- [x] Version 1.4, the first weekly release, 2026-12-29. Live
  - [x] Names suggested while searching, 2026-12-28 (see "Website").
  - [x] Better filters on the Cards and Collection pages, 2026-12-29 (see "Filters" under "Website").
  - [x] A shorter wait when the API has been asleep, 2026-12-29 (see "Deployment").
  - [x] A look inspired by Steam on every page, from a mock-up Dennis approved, 2026-12-28: charcoal and
    violet, a new home page, a search bar on every page (see "Website").
  - [x] A timeline of set releases on the home page, from a mock-up Dennis approved, 2026-12-29 (see
    "Website").
  - [x] The dashboard on a page of its own, reached from the menu, 2026-12-29.
- [x] Version 1.4.1, dashboard periods offered only when they show something, and remembered, 2026-12-29
  (see "Dashboard"). Live
- [x] Version 1.5, swapping the cards of an agreed trade, 2026-12-29 (see "Trades"). Live
- [x] Version 1.5.1, pages that load in downwards (see "Cascade") and tests of a whole trade and its speed,
  2026-12-29. Live
- [x] Version 1.5.2, the browser tests in Safari's engine and the faults they found, 2026-12-29, on branch
  `version_1.5.2`. Live
- [x] Version 1.6, the phone layout and new filters, from mock-ups Dennis approved, 2026-12-29 (see "Phones" and
  "Filters" under "Website"). Live
- [x] Version 1.7, a set filter in collections, 2026-12-29 (see "Filters" under "Website"). Live
- [x] Version 1.7.1, set codes with a number named and accepted everywhere, 2026-12-30 (see "Suggestions" under
  "Website"), on branch `version_1.7.1`. Held for the next weekly release:
  the site stays on 1.7 until the week of 2027-01-04 (Dennis, 2026-12-30)
- [ ] **Next: version 2.0**, paid AI deck upgrades
- [ ] No version yet: the hosted MCP server
- [ ] By about 2027-03-19, whatever the version: the end of Google's free trial (see "Deployment" below)

Finished, with what is left to check:

- [x] Step 1: repo setup, `.gitignore`, `docker-compose.yml`, `db/schema.sql`
- [x] Phase 1: `scripts/ingest_scryfall.py` (delta ingestion, prices, pruning); live run verified
  2026-12-14 (35,056 cards, ~6s, 71 MB table). Embedding step removed 2026-12-15 (see below)
- [x] Phase 2: `search_cards` service + `core/validator.py`; reviewed 2026-12-15: 186 tests
  passing plus 20 live-data tests (`--live`) on all 35,056 cards, ruff clean
  - [x] `core/decklist_parser.py` + `core/validator.py` + `services/deck_validation.py`;
    166 tests plus 13 live-data tests, 98% coverage at the time, 2026-12-15
  - [x] `services/search.py` `search_cards` (Postgres full-text search, no key); 40 tests
    plus live search checks, under 0.5 s on the full table, 2026-12-15
- [x] Phase 3: `POST /deck/analyze` and `POST /deck/suggest` on the user's own Anthropic key
  (bring-your-own-key), with the launch checklist below built in, not bolted on; closed
  2026-12-15: 267 tests passing plus 21 live-data tests, ruff clean, both routes verified
  against the real Anthropic API
  - [x] 3a: key handling (`services/llm/client.py`), rate limits and HTTPS rule
    (`api/limits.py`), free `POST /deck/validate`, `POST /deck/analyze` audit with cache;
    `ANTHROPIC_API_KEY` removed from config. 232 tests + 20 live, 2026-12-15
  - [x] 3b: `POST /deck/suggest` agent (`services/llm/agent.py`, deckbuilding tier) with
    server-enforced search filters and validator re-checks (`services/suggestion_check.py`).
    252 tests + 20 live, 2026-12-15
  - [x] Live run with a real Anthropic key, 2026-12-15, on a 100-card five-color Infinite Guideline
    Station deck: `/deck/analyze` on Sonnet 5.5 returned a full audit with no dropped card
    names; `/deck/suggest` on Opus 5.5 reused the cached audit, made 4 model calls and 7
    searches, and proposed 10 adds (all found by search, all under the $10 budget) and 10
    cuts; nothing dropped, resulting deck valid at 100 cards. The live run also surfaced two
    validator gaps, both fixed first: legendary Spacecraft as commanders, and Secret Lair
    alternate names (e.g. "Man-Thing, Marsh Protector") not resolving (see Known gaps)
- [ ] Phase 4: accounts + inventory (hosted auth, `printings` and `inventory_items` tables,
  inventory API, CSV import); see "Accounts and inventory" below. Needs no AI key, so it
  is part of the free tier every user gets
  - [x] 4a: `printings` table, filled by the default_cards pass (same skip rules, pruned with
    the 90% guard, unchanged rows never rewritten), plus `GET /api/printings?set=&number=` and
    `GET /api/cards/{oracle_id}/printings`. Live run 2026-12-15: 101,251 printings of 33,787
    cards, (set, number) unique across all of them, whole sync 16 s, a second run wrote
    nothing; 312 tests with `--live`. Awaiting review
  - [x] 4b: Supabase Auth sign-in check (`app/auth.py`, `GET /api/me`): tokens verified
    locally against the project's public keys, user ID from the token only. 45 new tests,
    357 with `--live`; the real project's ES256 key parses and a forged token under its key
    ID is rejected, 2026-12-15. First genuine token accepted 2026-12-22, from the Phase 5 website
    running locally. Awaiting review
  - [x] 4c-1: `inventory_items` and the collection API (`services/inventory.py`,
    `api/inventory.py`); the sync keeps owned printings and moves copies to reissued ones.
    34 new tests, 367 passing plus 24 live, 2026-12-15; live sync with the deferred
    set-and-number constraint clean over 101,255 printings; real cards added and listed for
    a test user. Awaiting review
  - [x] 4c-2: delete-my-account through one narrow database function, with the backend
    on a restricted role (decided 2026-12-15, over holding Supabase's secret key: no new
    secret, and the backend's login cannot read or change Supabase's users). 10 new tests,
    377 passing plus 24 live, 2026-12-15, against a stand-in for Supabase's auth tables;
    the real `auth.users` delete is checked at deployment. Awaiting review
  - [x] 4c-3: CSV import (`core/collection_csv.py`, `services/collection_import.py`,
    `POST /api/inventory/import`), preview by default, Replace or Add, all or nothing. Built
    from a real ManaBox export (2,416 rows, never committed): 2,412 rows import as 2,411
    entries and 3,289 copies; the 4 tokens are reported; a second import changes nothing;
    0.2 s locally. 57 new tests, 504 passing with `--live`, 2026-12-21. Excel left out: every
    common app exports CSV. Awaiting review
  - [x] 4c-4: CSV export (`GET /api/inventory/export`), 2026-12-22: an exported file imports
    back with no changes, checked on the real ManaBox collection and on a full 20,000-entry
    one. Awaiting review
  - [x] 4c-5: purchase prices (`paid_copies`, `paid_usd`; `POST /api/inventory/price`),
    2026-12-22: total paid, average and gain per entry and overall; imported from and
    exported to CSV. Awaiting review
- [ ] Phase 5: `frontend/` web UI;
  see "Website" below
  - [x] 5a: foundation, sign-in, account and collection pages, API access for the website
    (`ALLOWED_ORIGINS`), 2026-12-22. Tested in a browser at desktop and phone size against the
    local API and a stand-in for Supabase, then with a real Supabase sign-in and a real
    ManaBox import (2,411 entries, 3,289 copies). Awaiting review
  - [x] 5b: card search (`/cards/`), open to everyone, with "add to collection" for signed-in
    players, 2026-12-22. Mana symbols drawn as icons; the printings list sorts by any column.
    54 website unit tests and 17 browser tests, which caught 8 of 8 deliberate breakages.
    Awaiting review. The collection table sorts by any column too (`sortable_heading.tsx`)
  - [ ] 5c: decks, in two parts
    - [x] Deck checking (`/decks/`), open to everyone, 2026-12-22: paste a list, see it checked,
      priced and laid out by type with its mana curve; decks saved in the browser. 69 website
      unit tests and 21 browser tests. Awaiting review
    - [x] The AI review and upgrades on the player's own key (`deck_advice.tsx`), 2026-12-22.
      81 website unit tests and 25 browser tests. Awaiting review, and a run with a real key
      through the page
  - [ ] 5d: publish, in parts
    - [x] Vercel settings (`frontend/vercel.json`), `ALLOWED_ORIGINS` in Terraform and the
      privacy note, 2026-12-22. Live 2026-12-22 at https://mtgdeckwright.com
    - [ ] Live tests of sign-in, import, export and account deletion
    - [x] The dev card browser is gone, 2026-12-23: the API's `/` redirects to the site
    - [x] The domain, 2026-12-22: `mtgdeckwright.com` (Cloudflare DNS, unproxied, to Vercel);
      `www` redirects to it, and the API accepts it and `mtgdeckwright.vercel.app`
  - [ ] 5e: page redesign from mock-ups Dennis approves, one page at a time
    - [x] Home, 2026-12-22. Awaiting review
    - [x] Every page to one brief from Dennis, 2026-12-23: light theme by default with a dark
      switch, slow fades, a larger card window, lines instead of boxes.
      101 website unit tests and 28 browser tests. Awaiting review
    - [x] Filters always in view, one card to a row on a phone, deleting chosen cards or a whole collection,
      sign-in that returns to the page before, and a home page for the new direction, 2026-12-23.
      104 website unit tests and 36 browser tests. Awaiting review
    - [x] A more flavorful home page, in version 1.4, 2026-12-28
    - [x] The phone layout in detail, in version 1.6, 2026-12-29
- [x] Phase 6: `.github/workflows/sync_scryfall.yml` daily sync; see "Daily sync" below
  - [x] Workflow, strict live checks after each sync, `/health` checks the database. Its
    steps ran locally as the restricted `mtg_app` role, 2026-12-15: sync, 26 live checks,
    and a second run that correctly did nothing. 383 tests plus 26 live
  - [x] Found while testing, fixed: the skip rule read Scryfall's *representative* printing,
    which Scryfall had just moved to memorabilia reprints for 243 real cards (Tundra, Choke,
    Squirrel Farm...); a sync deleted them locally. Now decided by whether any printing is a
    game printing, plus a 100-card removal limit per run. Restored exactly: 35,057 cards,
    101,251 printings. Awaiting review
  - [x] One-time setup done 2026-12-16: schema applied to Supabase, `mtg_app` logs in through
    the Session pooler as `mtg_app.<ref>` (TLS 1.3) and sees rows under RLS; first workflow
    run (forced) loaded 35,057 cards and 101,251 printings in about a minute, 26 live checks
    passed against Supabase. Actions are pinned to commit SHAs (`setup-uv` publishes no
    major-version tag)
  - [ ] Watch for a week: the scheduled runs stay green, and the daily writes keep the free
    Supabase project from pausing
- [ ] Deployment: the API on Google Cloud Run (decided 2026-12-18); see "Deployment" below
  - [x] `Dockerfile`, Terraform in `infra/`, and `.github/workflows/deploy_api.yml` (test,
    build, push, roll out, health check). The image ran locally against the local database
    (health, search, HTTPS rule, non-root); `terraform validate` clean; the workflow's test
    job passed on a fresh Postgres 17 (386 tests). Client IP now read from the right of
    X-Forwarded-For. 2026-12-18. Awaiting review
  - [x] One-time Google Cloud setup and the first deploy, 2026-12-19: project
    `mtg-deckbuilder-2612` (free trial billing), 22 resources from Terraform, the deploy
    workflow passed tests, built, pushed, rolled out and saw `/health` answer 200 on its
    first run, so the deployer's narrow permissions are enough
  - [x] Checked on the live service, 2026-12-19: `/health` reports the database up (Supabase
    through the `mtg_app` login), card search answers, plain HTTP is redirected (302), AI
    routes without a key get the plain 401, and eleven AI requests each sent with a
    different fake X-Forwarded-For prefix were limited at the tenth like one client: Google
    does append the real address last
  - [ ] Before the free trial ends (about 2027-03-19): move to a paid account, and add the
    automatic billing kill switch first
- [x] Phase 8: value history and dashboard (version 0.9)
  - [x] 8a, recording, 2026-12-23 (see "Value history" below). Awaiting review, then several
    days in a row on the hosted sync
  - [x] 8b, the dashboard, 2026-12-23: the main page of a signed-in player (Dennis). 16 new API
    tests, 6 website unit tests and 7 browser tests. Awaiting review, and a look with real history
- [ ] Phase 9: open registration (version 1.0). Open since 2026-12-24; one outside player's full run is left
- [x] Phase 10a and 10b: friends (version 1.1)
  - [x] Usernames, 2026-12-23, before opening registration (see "Usernames"). Live
  - [x] Friend requests, 2026-12-24 (see "Friends"). Live
  - [x] Version numbers and update notes on the site, 2026-12-24; see "Versions" under Website. Merged

### Launch decisions (2026-12-15)

- **Static frontend.** The frontend is a Next.js static export (`output: "export"`) served
  from Vercel (until 2026-12-22 the plan was GitHub Pages); it calls the FastAPI backend on a
  separate host, with a hosted plain Postgres 17. No server components that fetch at request time, no Next API routes.
- **Claude only, bring your own key (BYOK) (decided 2026-12-15).** Users paste their own
  Anthropic API key; it is kept in browser `localStorage` and sent with each AI request in an
  `X-Provider-Key` header. The backend uses it for that one request and discards it.
  Strangers can only spend their own money. Everything that is not AI (search, validation,
  browsing) needs no key at all.
- **We pay for no AI** (until version 2.0). There is no key of ours anywhere: Gemini embeddings were removed and
  card search is Postgres full-text search. Our only running costs are hosting and the DB.
  Backend CORS allows the site's origin.
- **Backend on Google Cloud Run (decided 2026-12-18).** Over Fly.io (about $3 a month,
  always on) and AWS Lambda (needs an adapter and a shared store for the in-memory limits):
  Cloud Run runs the same container unchanged, allows requests up to 60 minutes, and bills
  only while requests run, so a hobby load fits the free allowance. Cost: a few seconds'
  wake-up after idle. Defined in Terraform, deployed by GitHub Actions without stored keys.
- **Saved decks live in browser `localStorage`** as versioned JSON (`{"version": 1, ...}`)
  keyed by `oracle_id`, never by card name, so the account system can import them. (Decks
  name cards, not copies: `oracle_id`. Inventory counts copies: `scryfall_id`, Phase 4.)
- **Two tiers (decided 2026-12-15).** Free for everyone: accounts, inventory tracking, the
  collection dashboard, card search, and deck validation; none of these call an LLM. With
  their own Anthropic key: AI audits and suggestions (BYOK). There is no free AI tier: we
  never put a key of ours behind the AI features, so users without a key get everything else.
- **Accounts + inventory are Phase 4**, after the AI endpoints and before the frontend, so v1
  launches with them. Design in "Accounts and inventory" below.
- **Bring your own Claude app (decided 2026-12-15).** Besides BYOK in our site, players can
  connect a hosted MCP server to the Claude they already use (claude.ai, the desktop app,
  Claude Code). Their Claude does the thinking on their own plan; our server only answers
  database and validator queries, so it costs us no AI and the player no API key. Nobody
  downloads or runs our code. Not in a version yet.

### Versions ahead (planned 2026-12-23, in versions since 2026-12-24)

Each version is useful by itself, so the site is never left with half a feature. Versions 1.x are free
and use no AI. **Proposed** marks a choice Dennis has not confirmed yet.

**Version 1.2: a friend's collection.** Read only, friends only.
- API: one route that gives a friend's cards, copies and today's prices, a page at a time, with the
  collection's search and filters. What they paid, their gains and their value history are never sent,
  not merely hidden (Dennis, 2026-12-24). Sorting by paid or gain is refused too, since the
  order alone would tell.
- Page: opened from the friends window; the collection's wall and table, with nothing to edit.
- The privacy note says that friends see your cards, in the same change.
- Done when: tests prove that strangers, former friends and blocked players get nothing, and that no
  answer holds what a friend paid.

Versions 1.3 and 1.5 are built; see "Trades".

Every version keeps the rules of this document: the user ID from the token only, and the privacy note
updated in the same change as anything new we keep or show to others.

### Paid AI upgrades (version 2.0, planned 2026-12-23)

Dennis's direction: collections, friends and trades stay free, and the AI deck building is what
people pay for. Built after trades, because the player's collection is what makes the advice better
than a chatbot's.

- Step 1, permission and costs, before any code: ask Anthropic whether the monthly API credits of
  Dennis's Claude plan may run a paid service (their credit terms say credits are for the account
  holder's use; if not, ordinary API billing); ask Wizards and Scryfall about charging; check
  Vercel's plan for commercial use; measure what real runs cost (a guess: $0.30 to $0.60 for
  upgrades, under $0.10 for a review).
- Step 2, better advice: upgrades from cards the player owns first, then ones friends could trade.
- Step 3, our own key: on the server only (Secret Manager), in its own Anthropic workspace with a
  monthly spend limit and auto-reload off, so the worst case is a pause, not a bill. A limit per
  player. This replaces "We pay for no AI" and the no-server-key rule of the launch checklist, for
  signed-in players with credits only. A player's own key stays free to use and is never mixed
  with ours.
- Step 4, credits: sold in packs, not as unlimited use (**proposed**), with one free review. A payment
  company takes the cards; we never see card numbers. A run that fails costs no credit. Terms of
  service, refunds and sales tax are settled first.
- Done when: tests show nobody can run the AI on our key without a credit, no credit is spent twice
  or lost, and the spend limit stops everything.

Other income, only once people use the site: links to buy a card that pay us a share, donations, or
a sponsor banner we host ourselves. Seeing cards, pictures and prices is never behind a payment.

### How the finished phases were planned (Phases 8 and 9)

**Phase 8: value history and dashboard.** First, because Scryfall gives only today's prices:
history cannot be filled in later, so each day without it is missing from every chart.
- 8a, recording: the daily sync saves one row per player per day, and prices of owned printings
  for gainers and losers. Built 2026-12-23; see "Value history" below.
- 8b, dashboard page: value against paid over time, biggest gainers and losers, and value by
  set, color, rarity and type. Buying cards raises the value without being a gain, so the
  chart always shows paid beside value. Days before the first record are said to be missing,
  never guessed.
- Done when: the hosted sync has recorded several days in a row, a second run on one day adds
  nothing, and deleting an account deletes its history.

**Phase 9: open registration.** Needed before anyone but Dennis can use the rest. Open since
2026-12-24. The lock is Supabase's "Allow new users to sign up" setting: turning it off closes
registration at once, and players who have an account still sign in. The site shows the new account
form only when built with `NEXT_PUBLIC_ACCOUNTS=on` (set by hand in Vercel, for Production).
- 9a: an email service (custom SMTP) in Supabase, so strangers can confirm and reset. Resend
  (Dennis, 2026-12-23): free up to 3,000 emails a month and 100 a day, sent from
  `auth.mtgdeckwright.com`. The page its links open is built; the service is set up by hand.
- 9b: database backups, with one practice restore. Done 2026-12-23 (see "Backups"): the first
  run stored 1,137 entries (356 KB), and Dennis restored that file from Google in a practice run.
- 9c: the account deletion test on the real project, and a limit on sign-up abuse: Cloudflare
  Turnstile (see "The check that you are a person"). Done 2026-12-23: the check is on, and a
  throwaway account was created and deleted on the real services.
- 9d: pages that work without Scryfall's picture servers. Built 2026-12-23: a picture or mana symbol
  that cannot be loaded is replaced by a plain one of our own (see "Missing pictures"). The first
  plan, our own copies in Cloudflare R2, was dropped: Scryfall's API rules appear to forbid
  republishing its data, no permission was found, and being blocked would cost us the card data too.
- Done when: someone outside the team registers, imports a collection and deletes the account.

### Launch checklist (blocks going public)

**User key handling.** We hold other people's keys for a few seconds per request; treat them
like passwords.

- [x] **Never stored**: no DB column, cache, session, analytics, or background job ever receives
  a user key. It lives in a local variable for the duration of one request. *Both AI routes:
  the key goes header -> `read_provider_key` -> `make_client` and nowhere else; the client
  is closed in `finally`; the audit cache holds results only; the agent's search closure
  never sees the key. Any new AI route must keep this shape.*
- [x] **Never logged**: scrub `X-Provider-Key` from access logs, error responses, exception
  traces, and error-reporting payloads. A test sends a request with a sentinel key, forces
  success and failure paths, and asserts the sentinel appears in no captured log output.
  *Proof: `test_sentinel_key_never_reaches_logs` (every logger at DEBUG, SDK included); 422s
  never echo request input (`invalid_request` handler); SDK errors are re-raised `from None`.*
- [x] **No server-side LLM key fallback**: a request without a user key gets `401`, never a
  silent fallback to a key of ours. `ANTHROPIC_API_KEY` is gone from `config.py` and
  `.env.example`; local development uses BYOK like everyone else. The model settings stay
  (they choose a model, not whose key pays). *Proof: `test_no_server_key_fallback`, and
  `test_request_goes_to_anthropic_with_the_users_key_only` (an `ANTHROPIC_API_KEY` or
  `ANTHROPIC_BASE_URL` in our environment is never used; the API host is pinned).*
- [x] **HTTPS only**: the deployed API rejects plain HTTP; no endpoint accepts a key otherwise.
  *Code done: `REQUIRE_HTTPS=true` makes AI routes refuse plain HTTP before reading the key
  (`test_https_required_when_configured`). Config done: Terraform sets `REQUIRE_HTTPS=true`,
  the image runs uvicorn with `--proxy-headers`, and Cloud Run redirects plain HTTP to HTTPS
  before it reaches us. Confirmed on the live service 2026-12-19 (HTTP gets a 302 to HTTPS).*
- [x] **Clear failures**: a rejected or out-of-credit key returns a plain message naming the
  provider ("your Anthropic key was rejected"), never echoing the key or the provider's raw
  error body. *Proof: `test_claude_failures_are_plain_and_safe` (401, 403, credit, 429 with
  Retry-After, 404, 5xx, 529, refusal, unreadable or cut-off answer, network failure).*
- [x] **Stated on the page**: the UI says the key is sent to our server per request, used once,
  and never stored, and that statement is kept true. *`deck_advice.tsx`, above the button that
  saves the key; `advice.spec.ts` checks the words are there, that the key goes to the two AI
  routes and nowhere else (the stand-in API fails any other request carrying it), and that
  removing it or signing out deletes it from the browser.*

**Limits that protect the user's money and our server.**

- [x] **Request size limits**: reject decklists over 250 lines and goal text over 500 characters
  before any LLM call; cap the agent's `search_cards` tool loop at a fixed number of iterations
  and `max_tokens` per request, so one request has a bounded cost on the user's key.
  *Proof: decklists 250 lines / 20,000 characters, goal 500 characters, budget >= 0, all
  422 before any call (`test_rejected_before_any_call`, `test_size_limits_reject_without_echoing_input`);
  `max_tokens` 16,000 per call; the agent makes at most 8 calls, the last with tools
  forbidden (`test_tool_loop_is_capped_and_ends_with_a_forced_answer`). Worst case per
  `/deck/suggest`: one Sonnet audit (skipped when cached) plus 8 Opus calls.*
- [x] **Cheap paths first**: parse and validate the deck before calling any model, so malformed
  input never costs anything; cache audits by deck hash so repeat requests are free.
  *Proof: both AI routes validate first (`test_invalid_deck_is_422_without_a_call`,
  `test_rejected_before_any_call`); audits are cached and `/deck/suggest` reuses a cached
  audit (`test_repeat_audit_is_served_from_cache`, `test_cached_audit_is_reused`).*

**Limits that protect our server.**

- [x] **Per-client rate limit** on public endpoints (search, validation, AI routes), by client
  IP, returning `429` with `Retry-After`. Search costs only DB time now, so the limit guards
  the server, not a bill. In-memory counters are fine while the backend is a single instance;
  use a shared store (e.g. Redis) before scaling out. Behind a proxy, read the client IP from
  the host's trusted forwarding header, never a client-supplied one. *Proof: `api/limits.py`
  (AI 10/min, free 120/min per IP, env-configurable; `TRUSTED_CLIENT_IP_HEADER` names the
  proxy's header, X-Forwarded-For is never trusted by default, and a list header is read
  from the right, the entry our proxy appended); `test_limits.py` and the
  rate-limit tests in `test_deck_api.py`. Any new public route must add a limit dependency.
  `/health` has no limit (hosts poll it) but reuses its answer for 5 seconds, so a flood of
  checks costs one database query every few seconds (`test_health_reuses_its_answer_...`).*
- [x] **Security headers** on every response (`main.security_headers`): HSTS, `nosniff`,
  `no-referrer`, `X-Frame-Options: DENY`, and a content security policy that lets nothing
  load or run on JSON responses. FastAPI's
  `/docs` and `/redoc` keep no policy because they load from a CDN. Error messages never
  repeat request input (`test_bad_query_values_are_not_echoed`).

**Account data (Phase 4).**

- [x] **User ID from the token only**: every inventory query filters on the user ID read from
  the verified JWT, never on one supplied in the request body, query, or path. *4b: signed-in
  routes get the user only through the `current_user` dependency, which reads the verified
  `sub` claim (`test_the_user_id_comes_only_from_the_token` sends a different ID in the
  query and a cookie). 4c: every collection query in `services/inventory.py` filters on the
  `user_id` argument, which the routes take from `CurrentUser` only; request bodies forbid
  extra fields, so a `user_id` in a body is a 422, not ignored. Proof:
  `test_players_never_see_or_touch_each_others_copies` and
  `test_deleting_everything_needs_confirmation_and_only_deletes_mine` (both fail when the
  filter is removed, checked 2026-12-15).*
- [x] **No passwords of ours**: sign-in is the auth provider's; we store no password hashes.
  *Supabase Auth holds them; our schema has no credential column and the backend needs no
  Supabase secret at all (public keys only).*
- [x] **Delete my account**: one endpoint removes the user's inventory rows and the auth user.
  *Code done (4c-2): `DELETE /api/me?confirm=delete-my-account` calls
  `app_private.delete_account`, which removes the collection and the Supabase user (its
  sessions cascade); proof in `test_privileges.py` and `test_account_api.py` against a
  stand-in auth schema. Run against the real Supabase project 2026-12-23, with a throwaway
  account: the user and its cards were gone, and nothing else was.*
- [x] **Sign-up email**: Supabase's built-in email reaches only the project's own team, 2 an
  hour, and is not for production (checked 2026-12-22). *Resend sends it (Phase 9a); a throwaway
  account was created and confirmed through it, 2026-12-23.*
- [x] **Backups** enabled on the hosted DB. *Daily (see "Backups"); a stored one was downloaded and
  restored in a practice run, 2026-12-23.*
- [x] **Privacy note**: the create-account form says what is kept: email, username, friends, trades and collection with
  its daily value (and that friends see its cards and prices, unless it is private), the password with Supabase, Resend's delivery logs, backups kept 30 days, and the hosts' request logs, which include IP addresses.

## AI architecture

Claude is the only model, always on the user's key (`services/llm/`, Phase 3). Prompts, the
`search_cards` tool schema, and the final JSON schema are defined once.

Two model tiers (decided 2026-12-15), set in `backend/app/config.py`:
- **Deckbuilding** (`claude_deckbuilding_model`, env `CLAUDE_DECKBUILDING_MODEL`, default
  `claude-opus-5-5`): the complex job. `/deck/suggest` is a multi-step agent that searches,
  weighs rules and synergy, and must return a valid diff, so it gets the strongest model.
- **Simple** (`claude_simple_model`, env `CLAUDE_SIMPLE_MODEL`, default `claude-sonnet-5-5`):
  every single-call job, starting with the `/deck/analyze` audit. A new AI job defaults to
  this tier unless it is agentic deckbuilding work.
- Both run on the user's key, so the tier sets the user's cost per request. Opus 5.5 is
  about 2x Sonnet 5.5 per token. Opus 5.5 defaults to `medium` effort, so set `effort`
  explicitly per call in Phase 3.

| Job | Who pays | Model (default, overridable via env) | Notes |
|---|---|---|---|
| Whole-deck audit (`/deck/analyze`) | User (BYOK) | Simple tier: `claude-sonnet-5-5` | One call; 100 cards of oracle text fit easily |
| Upgrade agent with tool calling (`/deck/suggest`) | User (BYOK) | Deckbuilding tier: `claude-opus-5-5` | Multi-step `search_cards` tool use, rules reasoning, strict JSON diffs |
| Card search (`search_cards`) | Nobody | none: Postgres full-text search | Claude writes keyword queries ("destroy all creatures"); SQL does the matching |

Why no embeddings (2026-12-15): semantic search needed a Gemini key of ours (a bill, rate
limits, a budget to guard) or a self-hosted embedding model. Full-text search with
Magic-aware settings finds the obvious cards on the live data (tested), and the agent
compensates for vague goals by trying several keyword queries. Revisit only if live testing
of `/deck/suggest` shows search, not reasoning, is the bottleneck.

Request flow for `/deck/suggest`:
1. Parse decklist -> resolve every line to an `oracle_id` (validator, exact match). No key needed;
   invalid decks are rejected here for free.
2. Audit with Claude on the user's key (or a cached audit passed in by the client).
3. Claude gets: deck (names + oracle text), audit, user goal, and one tool: `search_cards`.
4. Claude must end with JSON `{"add": [...], "cut": [...], "reason": "..."}` (enforced via a
   final forced tool call / schema, not by asking nicely).
5. Every `add` re-resolved against the DB and run through the validator (legality, color identity,
   singleton, budget). Invalid suggestions are dropped and reported, never silently "fixed".

## Deck API (Phase 3, `api/deck.py`)

| Route | Key | Rate bucket | Does |
|---|---|---|---|
| `POST /deck/validate` | none | free | parse, resolve, validate; returns cards (each with its `card`, the same fields as `/api/cards`), issues, parse errors, stats |
| `POST /deck/analyze` | `X-Provider-Key` | ai | the above, then a Claude audit (simple tier), cached |
| `POST /deck/suggest` | `X-Provider-Key` | ai | audit (cached or fresh), then the upgrade agent (deckbuilding tier), then validator re-checks; each add carries its `card` |
| `GET /api/cards` | none | free | the card listing; `q=` is part of a name or a set code (`MUL`, `MUL 33`, `mul33`), here and in the two listings below; `type=` and `text=` hold words to find in any order, with "quotes" for words kept together; `min_cmc`, `max_cmc`, `min_price` and `max_price` are the ends of a range (a card without a price is in none); `rarity=` keeps cards with any printing of that rarity; `set=` keeps one set's cards, by its code or name, one card (`MUL 33`), or those of every set whose name holds the words (`q=` also finds card names holding a code); `owned=true` or `false` keeps cards the caller owns or does not (needs sign-in, never cached; in the printings listing, that very printing); `format=` takes any of the 23 formats; `identity=UR` keeps cards of only those colors, and colorless ones only if `C` is among the letters (Dennis, 2026-12-23); `identity_all=true` wants all of the colors in one card, which the site asks for when several are chosen, unless told that some will do (2026-12-24); each card carries `legalities` (every format's status) |
| `GET /api/cards/names?q=` | none | free | up to 8 card names to offer while typing (`q` 2 to 100 characters): names starting with it, then names with a word that does, then the rest, most played first; for `MUL 33`, that card |
| `GET /api/sets/names?q=` | none | free | the same for names of sets, by name or code |
| `GET /api/inventory/names?q=`, `GET /api/friends/collection/names?username=&q=` | sign-in | free | the same, only of cards you own or a friend owns, or with `of=sets` the names of their sets; the friend's is refused exactly as their collection is |
| `GET /api/cards/{oracle_id}/legality` | none | free | the card's status in every format, and its recorded changes newest first (at most 200) |
| `GET /api/sets/timeline` | none | free | the last three main sets and up to five to come, oldest first: name, day, symbol, how many different cards are known and the nine dearest |
| `GET /api/legality/changes?format=&days=30&limit=100` | none | free | recent bans, unbans, restrictions and rotations across all cards (days 1 to 366, limit up to 500) |
| `GET /api/cards/printings` | none | free | every paper printing of the matching cards (same filters; price, `max_price` and `rarity` are the printing's own), with set, number and rarity. Sorts by any column, both ways: the card sorts plus `type_`, `rarity_`, `set_` (name) and `code_` with `asc` or `desc`, and `newest` |
| `GET /api/printings?set=C21&number=263` | none | free | one printing by its code (set case-insensitive); 404 if none |
| `GET /api/cards/{oracle_id}/printings` | none | free | every paper printing of a card, newest first; 404 for an unknown card |
| `GET /api/me` | Supabase sign-in (`Authorization: Bearer`) | free | the signed-in user's ID, own email, username (null until chosen), the day it may next be changed (null: now) and how many friend requests and trade offers await an answer; 401 without a valid token, 503 if sign-in is not configured |
| `POST /api/me/username` | sign-in | free | choose your username, or change it, once a year: `{"username": "..."}`, 3 to 20 letters, digits or underscores; 409 if it is not available or too soon |
| `GET /api/friends` | sign-in | free | your friends, requests received and sent, and players you blocked: usernames and dates only, plus which friends' collections are private, and whether yours is |
| `GET /api/friends/collection?username=` | sign-in | free | a friend's cards, copies and today's prices, searched, filtered and paged like your own collection; `missing=true` keeps cards you do not own yourself; no order by paid or gain (422); one same 404 for anyone who is not your friend; 403 for a friend who keeps theirs private |
| `POST /api/friends/privacy` | sign-in | free | `{"private": true}` closes your collection to friends, `false` opens it; answers with your lists |
| `POST /api/friends/request`, `/accept`, `/remove`, `/block`, `/unblock` | sign-in | free | `{"username": "..."}`; each answers with your new lists. `request` accepts if they asked first; `remove` also declines, and takes back your own; 404 for a name nobody has |
| `GET /api/trades` | sign-in | free | your trades with today's friends, those that await your answer first (at most 200); `give` and `get` as you see them, with the prices when offered and today's |
| `POST /api/trades` | sign-in | free | offer a friend a trade: `{username, give, get, cash_usd, cash_from_you}`, each side up to 50 entries as `{scryfall_id, finish, condition, language, quantity}`; 404 for anyone who is not a friend, 409 if either does not own the cards, 403 for asking from a private collection |
| `POST /api/trades/{id}/confirm` | sign-in | free | say that an agreed trade took place (`revision` as below); when both have, the cards change collections, all or none; 409 if one is gone or a collection is full |
| `POST /api/trades/{id}/change`, `/accept`, `/end` | sign-in | free | rewrite an open offer (then the other answers), accept one that awaits you, or decline, take back or call off. `change` and `accept` name the `revision` you saw; 409 if it changed since |
| `GET /api/inventory?q=&sort=&limit=&offset=` | sign-in | free | your collection, a page at a time (max 500), searched by name or set code, filtered like `/api/cards` (`text`, `type`, `identity`, `format`, `min_cmc`, `max_cmc`, and the copy's own `rarity`, `min_price` and `max_price`) and by `set` (as in `/api/cards`), `finish`, `condition` and `extras=true` (cards you own two or more of, in any printing), sorted by any column (`name_`, `code_`, `finish_`, `condition_`, `copies_`, `price_`, `value_`, `paid_` or `gain_` with `asc` or `desc`; empty cells last), with `found` (entries, copies and value of what matches) and totals over all of it: entries, copies, distinct cards, value, unpriced entries, total paid, and gain with the number of copies it covers |
| `GET /api/inventory/dashboard` | sign-in | free | your collection's value on every recorded day, today's totals and averages, the value by set, color identity, rarity, type, finish, condition, price band and release year, how concentrated it is, the ten most valuable entries, and the best and worst buys |
| `GET /api/inventory/movers?days=7` | sign-in | free | your five cards up the most and five down the most over about a week, month, three months or a year (`days` 7, 30, 90 or 365), each with its picture, and the first day we have prices for |
| `POST /api/inventory/add` | sign-in | free | add copies: `{scryfall_id}` or `{set, number}`, plus `finish`, `condition`, `language`, `quantity` (1 to 1,000) and `paid_each` (USD per copy; without it, from a pack at $0.40); returns the entry's new count |
| `POST /api/inventory/remove` | sign-in | free | same body; removing more than you own is 409, reaching 0 deletes the entry |
| `POST /api/inventory/price` | sign-in | free | set what every copy of one entry cost: the same body with `paid_each` (required; `null`: from a pack) and no `quantity`; 404 if you do not own it |
| `POST /api/inventory/price/clear?confirm=all-prices` | sign-in | free | count every card you own as from a pack, forgetting the prices of single purchases |
| `GET /api/inventory/cards/{oracle_id}` | sign-in | free | every copy you own of one card, across printings |
| `POST /api/inventory/delete` | sign-in | free | delete chosen entries with all their copies, together or not at all: `{"entries": [{scryfall_id, finish, condition, language}, ...]}`, 1 to 1,000; entries you do not own are passed over |
| `DELETE /api/inventory?confirm=everything` | sign-in | free | delete your whole collection |
| `POST /api/inventory/import?mode=replace&prices=auto&dry_run=true` | sign-in | free | import a collection CSV sent as the body (`text/csv`, UTF-8, up to 8 MB and 40,000 rows); a preview unless `dry_run=false`; `mode=replace` (default) makes the collection match the file, `mode=add` adds to it; reports every skipped row with its line and reason |
| `GET /api/inventory/export` | sign-in | free | download your whole collection as a CSV (name, set, number, finish, quantity, condition, language, purchase price, Scryfall ID); never cached |
| `DELETE /api/me?confirm=delete-my-account` | sign-in | free | delete your account: collection, username and Supabase user; `account_deleted` is false locally, where there is no Supabase user table |

Listing speed (both `/api/cards` routes). Supabase's free database (Nano) has 0.5 GB of
memory and a disk that drops to 5 MB/s once its daily burst (about 30 minutes) is used, so
anything that reads the full `cards` (~95 MB) or `printings` (~65 MB) table waits seconds.
- Filters, sorts and counts run on two slim materialized views, `browse_cards` and
  `browse_printings` (see "Browsing views" below), about 27 MB of data that stays in memory.
  Then only the page's rows are read from `cards` and `printings`, by primary key, and the
  count runs separately (skipped when a short page already gives the total).
- Indexes on the views: the default sort and A to Z read only the rows shown; trigram
  indexes (`pg_trgm`) answer "contains" searches on name, rules text and type.
- A search that is also a set code (2026-12-23, `core/set_code.py`) finds names containing it and
  that set's cards. One index lookup first asks whether such a set exists, so any other search
  keeps the fast name filter. About 50 codes are also words in names ("war", "ice"): both show, the set's own
  cards first in the default order.
- Accents are optional (2026-12-29, `services/accents.py`): the names that have any, about 100, are kept in
  memory for an hour and compared there, so the name index stays as it is and the schema did not change.
  `core/search_text.py` reads what was typed, curly quotes from phones included.
- Answers are kept in memory for an hour (`listing_cache`, 256 entries, per instance):
  card data changes once a day.
- Responses over 1 KB are gzipped (`GZipMiddleware`); no response carries a secret, so
  compression cannot leak one.
- Measured locally in 8 KB pages read per request (2026-12-20), before and after the views:
  default card list 12,552 to 312; name "bolt" 12,356 to 175; printings default 21,302 to
  1,839; commander printings by price 217,029 to 7,428. History: before 2026-12-19 each page
  also counted with `count(*) OVER ()` over full rows, writing 420 MB to temporary disk per
  printings page (5 to 17 s live).

Body for both deck routes: `{"decklist": "...", "format": "commander"}` (max 250 lines,
20,000 characters). An AI route runs cheapest first: HTTPS check, rate limit, size limits,
key present and well-formed, deck valid (DB only), audit cache, then Claude. Anything that
fails before Claude costs the user nothing.

The audit (`services/llm/audit.py`): counted stats (lands, curve, average mana value,
identity) come from our data; Claude gives judgment only (summary, game plan, strengths,
weaknesses, cards per role, upgrade priorities) as structured JSON (`output_config.format`),
validated with Pydantic. Card names in its answer that are not in the deck are dropped and
returned in `dropped_card_names`. The cache key is a hash of the deck's
(section, oracle_id, quantity) rows plus format, model and `PROMPT_VERSION` (bump it when
the prompt or schema changes); in memory, LRU 512, 24 hours.

The upgrade agent (`services/llm/agent.py`, `POST /deck/suggest`): body adds `goal` (max 500
characters) and `max_price_per_card` (USD). Claude (deckbuilding tier, effort `high`) gets
the deck, the audit and the goal, plus one tool, `search_cards`. Claude chooses only the
keywords, a type, a mana value cap, the sort and up to 20 results; the route fixes the
format, the commander's color identity, the budget, and "not already in the deck", so no
result can break them. A manual loop, at most 8 calls: the 7th call's tool results are
followed by a mid-conversation system message, and the 8th call sets `tool_choice: none`,
so the loop always ends. History is append-only (assistant turns are passed back exactly as
returned, thinking blocks included) and top-level `cache_control` caches the growing
prefix, so later rounds reread the deck at cache prices. The final answer is structured
JSON (`{"add", "cut", "reason"}`) parsed with Pydantic.

Then `services/suggestion_check.py` re-checks it (no LLM): cuts must be main-deck cards with
enough copies (never the commander or companion); adds must resolve to exactly one real
card, not already in a singleton deck, within budget; then the changed deck is validated
and any add the validator objects to (legality, color identity, copy limits, meld) is
dropped, repeating until none is at fault. Every drop is returned in `dropped` with its
reason. Problems no single add caused (deck size when adds and cuts do not balance) stay in
`resulting_deck.issues`; the deck is reported invalid, never patched. Each add also says
`found_by_search` (whether a search actually returned it).

Errors: Claude failures become `ClaudeFailure` with a fixed message (401 key rejected, 402
out of credit, 403 model not allowed, 429 Anthropic rate limit with `Retry-After`, 422
refusal, 502 unusable answer, 503/504 Anthropic unreachable or down). Request validation
422s list the field and reason but never repeat the input.

Note: Anthropic SDK 2.x sends the key as `Authorization`, not `x-api-key`; the tests check
for exactly one credential header, holding the user's key.

## Database (`db/schema.sql`)

Postgres 17 plus `pg_trgm` (a standard extension, for the card browser's "contains"
searches; on Supabase it lives in the `extensions` schema), local via `docker compose up -d` on host port **5433**, using the
official `postgres:17` image. (Until 2026-12-15 it was `pgvector/pgvector:pg17`, the same
Postgres 17; an existing volume works with either, since no database ever had the extension.)
Portable to Supabase/Neon: the schema is idempotent, just run it against their URL.

`cards` (one row per Oracle card, PK `oracle_id`):

| Column | Type | Source / notes |
|---|---|---|
| `oracle_id` | UUID PK | `oracle_id`; for `reversible_card` layout it lives on `card_faces[0].oracle_id` |
| `name` | text | `name` (full, `"A // B"` for multi-face) |
| `face_names` | text[] | `card_faces[].name`, or `[name]` |
| `layout` | text | `layout` |
| `mana_cost` | text | `mana_cost`, else `card_faces[0].mana_cost` |
| `cmc` | numeric(9,1) | `cmc` (numeric: half-CMC Un-cards; Gleemax has cmc 1000000) |
| `type_line` | text | `type_line`, else faces joined with `" // "` |
| `oracle_text` | text | `oracle_text`, else faces joined with `"\n//\n"` |
| `card_faces` | jsonb | per face: `name, mana_cost, type_line, oracle_text, power, toughness, loyalty` only |
| `colors`, `color_identity`, `keywords`, `produced_mana` | text[] | same-named fields, default `[]` |
| `power`, `toughness`, `loyalty` | text | text, since `*` and `1+*` exist |
| `legalities` | jsonb | `legalities` as-is, e.g. `{"commander":"legal"}`; values: legal, not_legal, restricted, banned |
| `game_changer` | bool | `game_changer` (Commander brackets) |
| `edhrec_rank` | int | `edhrec_rank` |
| `prices_usd` | numeric(10,2) | **Cheapest real paper printing**, any finish, from `default_cards` (see price pass). Seeded on insert from the oracle printing (`usd`, then `usd_foil`, then `usd_etched`) |
| `image_uris` | jsonb | URLs only: `small, normal, large, art_crop`. Multi-face: `{"faces": [{...}, {...}]}` from `card_faces[].image_uris` |
| `scryfall_uri` | text | link out |
| `content_hash` | char(64) | sha256 of the rules text only (see below) |
| `search_tsv` | tsvector | generated by Postgres from name (weight A), type line (B), rules text (C) with the `mtg_english` config; GIN-indexed |

`legality_changes` (2026-12-20): one row per change of a card's status in one format (card,
format, old and new status, when the sync saw it). Written by the `cards_legality_changes`
trigger on `cards`, so any writer records changes; only formats present before and after are
compared, so a format Scryfall adds or drops is not a change for 35,000 cards. Starts empty:
Scryfall publishes only current status, so earlier bans cannot be backfilled. Goes with its
card when the card is pruned. `mtg_app` may insert and read it, never edit it.

`sync_runs`: one row per ingestion run (card and printing counts, status, error). `printings`: one row per paper printing (Phase 4, below). `sets` (2026-12-29): every set Scryfall lists, with its type, parent, day and symbol.
`collection_values` and `owned_prices`: value history (Phase 8a, below). `players`: usernames and whether the collection is private; `friendships` and `blocks`: friends (below). `trades` and `trade_items`: trades (below).

### Ingestion rules (Phase 1)

- Manifest: `GET https://api.scryfall.com/bulk-data` (the API host, not scryfall.com), pick
  `type == "oracle_cards"`. As of Dec 2026 Scryfall publishes **gzipped JSONL** under
  `jsonl_download_uri` (~26 MB compressed) and no longer sends `download_uri`. The reader sniffs
  gzip by magic bytes and handles both JSONL and the legacy JSON array.
- Scryfall requires a `User-Agent` and `Accept` header on API calls; be polite (< 10 req/s).
- Stream-parse (`ijson`), never `json.load` the whole file. Download to a temp dir, delete in `finally`.
- Skip non-game objects: layouts `token`, `double_faced_token`, `emblem`, `art_series`,
  `vanguard`, `scheme`, `planar`, `reversible_card` (reprints whose faces reuse another card's
  oracle_id); skip any `type_line` starting with `Token` (Roles in normal sets) or equal to
  `Card` (helper objects like "Red Mana"). Dedupe by oracle_id within a run.
- Set types `memorabilia`, `token`, `minigame`: an oracle object's `set_type` is that of the
  ONE printing Scryfall picked to represent the card, and Scryfall changes the pick. So such a
  card is skipped only if none of its printings in `default_cards` is a game printing
  (`game_printing_oracle_id`: paper, not oversized or gold-bordered, not one of these set
  types). That keeps Tundra when its representative is a Collector's Edition-style reprint,
  and still drops the 63 objects with no game printing (Theros Hero cards, Dungeons,
  challenge-deck cards, "1996 World Champion"). Hence `default_cards` is downloaded and
  scanned before the cards are upserted, on every run.
- Pruning: after a full file is upserted, cards whose oracle_id was not in it are deleted
  (`sync_runs.cards_removed`), except cards someone owns. Refused (`PruneRefused`, run marked
  failed, nothing deleted) if the file holds < 90% of current rows (a truncated download), or
  if more than 100 cards would go in one run (a mapping bug; the 243-card loss above slipped
  under the ratio guard). `--allow-mass-removal` lifts the second guard after a human check.
- Never store: flavor text, artist, illustration ids, prices other than USD, image blobs.
- Rules text = `name | mana_cost | type_line | oracle_text` (faces joined). `content_hash` is
  sha256 of exactly that string. Prices/legalities/ranks are upserted every run but do NOT change
  the hash, so a changed hash means errata (`sync_runs.cards_updated`), e.g. to invalidate
  cached audits later.
- Upsert with `INSERT ... ON CONFLICT (oracle_id) DO UPDATE`. A `WHERE (...) IS DISTINCT FROM
  (...)` guard skips no-op updates so unchanged rows are not rewritten every day.
  `search_tsv` is a generated column, so search text follows errata with no extra step.
- No API keys: ingestion talks only to Scryfall.
- Sets (version 1.4): every run also reads `https://api.scryfall.com/sets`, one small request, since a set can be
  announced on a day when no card changes. If it fails, or the list is under 90% of ours, the old list
  stays, the cards are updated all the same, and the run exits 1 so GitHub emails.
- If Scryfall's `updated_at` is not newer than the last successful run, nothing is downloaded
  and no run is recorded (override with `--force`).

- Price pass: `oracle_cards` prices ONE "most recognizable" printing (Dark Ritual: $11.61 Marvel
  precon vs $0.44 cheapest of 49 printings), useless for budget goals. After the oracle upsert,
  the script streams `default_cards` (~81 MB gz, every printing), keeps min(usd, usd_foil,
  usd_etched) per oracle_id, ignoring digital, oversized, gold-bordered (World Championship) and
  non-game printings, and COPYs the result into `prices_usd`. The oracle upsert never updates
  `prices_usd` on conflict, so the two writers never fight. `--skip-prices` writes no prices
  or printings (the file is still read, to decide which cards are real).
- Printings (Phase 4): the same pass maps each printing (`map_printing`, same skip rules) and
  `sync_printings` makes the `printings` table match the file in one transaction: rows of
  cards not in `cards` are counted and skipped (helper objects like Storm Counter), rows gone
  from the file are deleted first (so a renumbered printing never collides with the unique
  set-and-number index), then an upsert with an `IS DISTINCT FROM` guard. Refused
  (`PruneRefused`) if the file holds < 90% of current rows. `sync_runs.printings_seen` and
  `printings_removed` record it. A repeated id or code in the file is logged and dropped.
- Size, measured 2026-12-15 after `VACUUM FULL`: `cards` 82 MB, `printings` 69 MB, database
  159 MB. Daily syncs update most `cards` rows (EDHREC ranks move), and Postgres reuses that
  space rather than shrinking, so expect about 250 MB in steady state before inventories.
- Browsing views (card browser, 2026-12-20): `browse_cards` (name, type, rules text,
  identity, mana value, price, rank, `playable` formats, printing `rarities`) and
  `browse_printings` (ids, rarity, release date, set code, number, cheapest-finish `price`).
  Materialized views, rebuilt by every sync run (`refresh_browse`, about 2 s
  locally, 50 s on Supabase on 2026-12-21,
  `REFRESH ... CONCURRENTLY` so readers are never blocked); they lag the tables only inside
  a run. About 50 MB with indexes (local database 252 MB that day). Changing a definition
  needs `DROP MATERIALIZED VIEW ... CASCADE` and a re-run of the schema (CREATE ... IF NOT
  EXISTS keeps an old definition).

Code map: `backend/app/ingest/scryfall_mapping.py` (pure mapping + hashing),
`backend/app/ingest/repository.py` (SQL), `scripts/ingest_scryfall.py` (CLI orchestration),
`backend/app/api/printings.py` (printing lookups), `backend/app/auth.py` (sign-in check),
`backend/app/api/account.py` (signed-in routes), `backend/app/services/inventory.py` and
`backend/app/api/inventory.py` (the collection), `backend/app/core/collection_csv.py` and
`backend/app/services/collection_import.py` (CSV import). `scripts/dev_server.sh` starts the local API
(database first). `scripts/supabase_psql.sh` opens `psql` on the hosted database through the
local container (host from `.env`, password asked each run, never stored or put on a command
line).

Data quirks seen in the live file (relevant to Phase 2):
- An oracle object's set, set type, prices and images come from one representative printing
  that Scryfall re-picks without notice (2026-12-15: 243 real cards moved to memorabilia
  reprints overnight). Never decide anything about the card from those fields alone.
- Names are NOT unique: Un-set variants (Everythingamajig x6) and playtest cards share names with
  real cards (Pick Your Poison, Red Herring, Fast // Furious). Name resolution must prefer the row
  legal in the requested format, then lowest `edhrec_rank`; report ambiguity instead of guessing.
- 1,616 cards are legal in no format (Un-cards, old "Summon" promos, Stickers). Format filters
  exclude them; they have no `edhrec_rank`, so popularity sorts put them last.
- Meld results (e.g. Brisela) exist as their own rows; they are not deckable on their own and
  the validator rejects them. Empty `mana_cost` does NOT identify them: front-face meld lands
  (Hanweir Battlements, Argoth) have none either. A meld result is `layout = 'meld'` with no
  "meld" in its oracle text (fronts explain the meld; results do not).
- Face names collide with real cards: `prepare`-layout cards (Dec 2026) carry a classic spell
  as their second face ("Emeritus of Conflict // Lightning Bolt", "Harmonized Trio //
  Brainstorm", 20+ staples). Name resolution must prefer a full-name match over a face match,
  or every deck with Lightning Bolt comes back "ambiguous".

### Value history (Phase 8a, `ingest/value_history.py`)

- `collection_values`: one row per player per day (UTC): value, paid, gain and the copies it
  covers, copies, distinct cards, entries without a price. The same sums as the collection page,
  held together by a test. Kept for good, about 70 KB a player a year.
- `owned_prices`: USD prices of every printing somebody owns, once per calendar week. No user in
  it. Weekly for 63 days, then the first record of each month, up to 13 months. A full year of
  weekly prices was the plan; it would not fit (below).
- Every run of the sync records, also when Scryfall's file is unchanged (collections change
  anyway) or the download failed (the stored prices are what the site showed that day). A
  second run on one day updates that day and adds nothing. If recording fails the run exits 1, and
  a live check fails if a collection is missing, so GitHub emails.
- An emptied collection gets rows of zeros: not the same as a missing day, which stays missing.
  Emptying a collection keeps its history (reimporting is the usual reason); deleting the
  account deletes it. `mtg_app` cannot delete it any other way.
- When Scryfall reissues a printing under a new id, its price history moves with the copies.
- Size, measured on a scratch database with random collections of 2,400 printings, after 16
  months: 7 MB for one player, 85 MB for 15 who share almost no cards (the worst case; about 120 MB
  was free on 2026-12-23). The space alarm sounds long before that; keeping fewer weeks is the first
  thing to cut.

### Usernames (Phase 10a, `api/account.py`, `components/choose_username.tsx`)

- `players`: user ID, username, when chosen. 3 to 20 letters, digits or underscores, unique whatever the
  capitals. The database decides who was first. Names that would pass for ours (admin, support...) are
  not available.
- **Signing in stays by email** (Dennis, 2026-12-23): Supabase knows accounts by email only, so signing
  in by username would mean passwords through our server, or a public way to turn a username into an
  email address.
- **No player's email address reaches another.** None of our tables holds one, `mtg_app` cannot read
  Supabase's, and `GET /api/me` returns only the address in the caller's own token. A test asks every
  signed-in route as a second player. On the site it shows only on the player's own Account page.
- Chosen at the first sign-in, after the email is confirmed, so only real accounts can take a name or
  learn that one is taken. The dashboard and collection wait for it; the Account page does not, so
  anyone can sign out or delete the account.
- Changed at most once a year (Dennis, 2026-12-23), counted in UTC days (`changed_on`). Choosing the
  first one does not count, so a typo can be put right. The name before (`previous_username`) stays
  its owner's until their next change, so nobody can take it over and pass for them. Changes go one at
  a time, under a lock, since the unique index does not cover previous names.
- `mtg_app` cannot move a name to another player. Deleting the account frees both. In every backup.
- If the server does not say whether there is a username, the site carries on without asking.

### Friends (Phase 10b, `api/friends.py`, `components/friends_window.tsx`)

- **A window, not a page** (Dennis, 2026-12-24: "like how steam games work with friends"). Docked in the
  bottom right corner, moved by its title bar, opened from the header, over whatever page the player is
  on, which keeps working behind it. It is held in the root layout, so it stays open from page to page,
  and asks for the lists again on each. On a phone it fills the screen below the header, and closes when
  a page is opened. `/friends/` still works: it opens the window and
  moves on to the dashboard, so a refresh does not open it again. A friend's collection
  stays a page.
- `friendships`: one row per pair, a request until `accepted_at` is set; a unique index over both orders
  means two players can never hold two. `blocks`: who blocked whom. Both point at `players`, so
  deleting an account removes them on either side.
- Asked by exact username only; there is no list of players. Routes name players by username both ways,
  never by user ID or email. At most 50 unanswered requests per player.
- **A blocked player is not told.** Their request stays on their own list as if unanswered, and later
  ones look sent. Blocking ends a friendship; unblocking does not bring it back. A friend who is removed
  or a request that is declined simply disappears from the other's list.
- Changes to one pair happen one at a time, under a lock, so asking, accepting and blocking at the
  same moment always leave one clear state.
- **A friend's collection** (version 1.2, `app/friends/collection/`). Read only. One query looks for an
  accepted friendship and no block in either direction, on every request, and only then is anything of
  theirs read. Anyone else gets one same 404, whoever they are.
- The check itself is `services/friendship.py`, which trades use too.
- What is sent is a list of named fields (`SHARED_FIELDS` and `SHARED_TOTALS` in `services/inventory.py`),
  so a field added to collections later stays private until it is named there. Never what was paid,
  the gain or the history (Dennis, 2026-12-24), nor an order by them, which would tell. A test holds
  the list written out.
- **Private collections** (version 1.2.1, `players.collection_private`, off unless the player turns it on:
  a switch in the friends window). Friends then get a 403 that says so, and their list shows it; anyone who
  is not a friend still gets the 404 and learns nothing. It works one way: a player with a private
  collection still sees those of friends.
- `shared_collection` is the one function there whose user is not the caller. Anything else shown to
  friends must go through the same check.
- The page uses the wall, table and filters of the player's own collection
  (`collection_lists.tsx`, `collection_filters.tsx`); the columns for paid and gain exist only for
  entries that hold them.
- `GET /api/me` counts waiting requests, for the mark beside Friends in the header. Nothing is emailed.
- In every backup. After a move to a new Supabase project, friendships follow each returning player.

### Trades (version 1.3, `services/trades.py`, `api/trades.py`, `app/trades/`)

- `trades`: the two players, whose answer is awaited, the cash noted and when it expires (14 days after the
  last change). `trade_items`: each side's cards, with the price of one copy on the day of the offer. The
  server sets the prices; a request cannot. Both tables go with either player's account.
- **Only the two players, only while friends.** Every query asks for both at that moment; anyone else gets
  one same 404. When a friendship ends or a player is blocked, open and agreed trades are called off in the
  same transaction, so they do not come back to life if the two are friends again.
- **A private collection** (Dennis, 2026-12-24): its owner can offer their own cards, and nobody can pick from
  it. The other player can keep or lower what the owner put into an offer, never add to it. The refusal
  comes before looking at what is owned, so it tells nothing about the collection.
- **Nothing is accepted unseen.** Every change counts `revision` up, and accepting names the one that was on
  screen. Changes between two players happen one at a time, under the same lock as friendships.
- Accepting checks that both still own the cards, and changes no collection yet. One copy can be in several
  open offers, but in one agreed trade only: see below.
- **Agreed cards are set aside** (version 1.5; Dennis, 2026-12-29). Offering and accepting count only copies
  that no other agreed trade holds (`_set_aside`). Nothing is stored for it: it is read from the agreed
  trades, so calling one off frees its cards. Accepting takes a lock on both collections, so two friends
  cannot be promised the same copy at one moment. The owner can still remove such a card; the trade then
  says that it is missing, and cannot be finished until it is back.
- **The swap** (version 1.5, `services/swap.py`). Each player presses "We traded" once they have met
  (`starter_confirmed`, `other_confirmed`). The second press checks again that both own everything, and
  moves the cards both ways in one transaction, or changes nothing and says why. Collections are locked in
  one fixed order, shared with imports, so two trades finishing at once wait for each other. Until the
  second press either can call it off; afterwards nothing can be undone on the site. Trades agreed before
  version 1.5 may have been swapped by hand already: the release notes say to call those off.
- **What the cards cost carries over** (Dennis, 2026-12-29, over their price that day or a pack's). The ones
  received count as having cost what the ones given did, plus the cash paid or less the cash received, and
  never below zero. It is divided among them by their prices in the offer, to the cent. So a trade changes
  what a player paid in all by the cash alone, unless they got no cards (then the cost leaves with the
  cards, as when removing them) or more cash than their cards cost. Copies from a pack leave first, at $0.40, as when removing.
- Cash is a note. The site never moves money.
- The sync keeps a printing that is part of a trade, and moves the item when Scryfall reissues it, as for owned ones.
- At most 50 unanswered offers per player. 100 closed trades are kept per pair: those that took place first,
  then the newest. Agreed ones are never thinned out.
- Past trades are seen by both while they are friends. A deleted account takes its trades along, out of the
  other player's history too, since we promise to delete everything; the cards that were swapped stay.
- The offers that wait, and trades the friend has confirmed and you have not, count into the mark beside Friends in the header; the Trades page opens from the
  friends window. The site hides both while the
  API does not know trades (it is published a few minutes before the API).
- In every backup.

### Dashboard (Phase 8b, `services/dashboard.py`, `components/dashboard.tsx`)

- A page of its own, `/dashboard/`, first in the menu after Home (Dennis, 2026-12-29; until then it
  took the place of the main page). Signing in lands on it unless it was asked for from another page.
- One dense page with everything in view (Dennis, 2026-12-23: "a dashboard for analysts"): eight
  figures, value against paid, price changes, sets, price bands, concentration, release years,
  colors, types, rarity, finish, condition, the ten most valuable cards, best and worst buys. Panels
  are divided by hairlines, not boxed. Every page has the same
  width since 2026-12-29 (Dennis), so the header stays where it is.
- One period (1W, 1M, 3M, 1Y) sets the chart, the change and the price changes together. A longer one
  is offered only once there are recorded days the shorter one leaves out (2026-12-29); before that both
  would show the same. The choice is kept in `localStorage` (`deckwright_period`); without one, or when it is
  not on offer, the page opens on the longest one the history fills.
- Value against paid by day, from `collection_values`. The line breaks at a day that was not
  recorded. Buying cards raises the value without a gain, so a change with purchases in it names
  them and is not colored as a gain. Charts read by pointer or arrow keys (`use_reader.ts`).
- Price changes: today's price against the last one recorded a period ago (up to 31 days older, since
  old prices are monthly), times the copies owned now, each finish against its own past price.
- Average, median, concentration, top cards and buys count only copies with a price today; best and
  worst buys count a card from a pack at $0.40.
- Breakdowns read `browse_cards`, not `cards`, so they stay in memory on the hosted database. The
  whole page takes 0.04 s in the database for 2,400 entries locally.

### Search rules (Phase 2, `services/search.py`)

`search_cards(conn, query, SearchFilters(...), k, sort)`: Postgres full-text search, no AI, no
key. The query goes through `websearch_to_tsquery('mtg_english', ...)`, so it accepts
search-box syntax: `destroy creature` (all words), `"destroy all creatures"` (phrase),
`counter OR return`, `removal -creature`.
```sql
FROM cards, websearch_to_tsquery('mtg_english', %(query)s) AS q(tsq)
WHERE search_tsv @@ q.tsq
  AND NOT (layout = 'meld' AND oracle_text NOT ILIKE '%meld%')   -- no meld results
  AND legalities ->> %(format)s IN ('legal', 'restricted')
  AND color_identity <@ %(identity)s::text[]
  AND cmc <= %(max_cmc)s
  AND type_line ILIKE %(type_pattern)s             -- user % and _ escaped
  AND (prices_usd IS NULL OR prices_usd <= %(max_price)s)
  AND oracle_id <> ALL(%(exclude)s::uuid[])        -- e.g. cards already in the deck
ORDER BY ts_rank_cd(search_tsv, q.tsq, 32) DESC, edhrec_rank   -- or popularity first
LIMIT %(k)s                                        -- 1..50
```
- **`mtg_english`, not `english`**: Postgres's English config drops stop words (all, each, you,
  not, other), which carry the meaning in Magic. With it, `"destroy all creatures"` also
  matched Murder ("destroy target creature"). `mtg_english` keeps English stemming
  (creatures ~ creature) and drops no words; defined in `db/schema.sql`.
- Name matches outrank type-line matches outrank rules-text matches (tsvector weights A/B/C).
- Every filter is optional; filters are hard constraints. `restricted` counts as playable.
- Invalid input (empty, too long, bad format/identity, negative limits, punctuation-only)
  raises `SearchError` with a safe message.
- Under 0.5 s on the full table (live test, best of three tries, so one slow moment on
  Supabase right after a sync does not fail the job); the GIN index does the matching.

### Validator rules (Phase 2, `core/validator.py`, pure functions, no LLM)

Pipeline (`services/deck_validation.check_decklist`): `core/decklist_parser` (text -> entries)
-> `lookup_cards` (the one DB query: every card whose full name or any face name matches in
lower case, through `card_lookup_names` and its index `cards_lookup_names_idx`) -> `resolve_entries` (one card per name) -> `validate_deck` (format rules). No user
key needed, so it runs before any LLM call. Rule details live in the `validator.py` docstring.

- Card existence: exact case-insensitive match on `name` or any `face_names` entry; a full-name
  match always beats a face-name match.
- Several matches: the single format-legal one wins; several legal ones are `ambiguous_name`
  (never guessed); none legal picks the lowest `edhrec_rank`, which then fails legality.
- Format legality: `legalities[format] in {"legal", "restricted"}`; restricted means max 1 copy.
- Commander-style (`commander`, `duel`, `brawl` 100; `standardbrawl` 60): exact size incl.
  commander(s); singleton except basic lands, "any number of cards named", and "up to N cards
  named" (Nazgul, Seven Dwarves); the commander is a legendary creature, a legendary Vehicle
  or Spacecraft with a power/toughness box (rule 903.3 since Edge of Eternities; Deep Space 9
  and The Eternity Elevator have none, so they cannot lead), or says it can be your commander;
  one commander or a valid pair (Partner, Friends forever,
  Background, Doctor's companion); every main and companion card's `color_identity` is a
  subset of the commanders' union. Sideboard entries are a warning, not counted.
- Constructed (60-card formats): min 60 main, max 4 copies across main + sideboard except
  basics, sideboard (companion included) <= 15.
- Issues carry a stable `code` for the frontend; `sideboard_ignored` is a warning, every
  other code makes the deck invalid.
- Known gaps: "Partner with <name>" is treated as plain Partner; Pauper Commander,
  Oathbreaker, Gladiator unsupported; names match exactly (no accent folding: "Nazgul" does
  not find Nazgûl); Universes Beyond alternate names printed on some Secret Lair cards
  ("Man-Thing, Marsh Protector" for Bristly Bill, Spine Sower) are not stored, so they do not
  resolve (Scryfall's `flavor_name` would fix it); Markdown decklists (`**Heading**` lines,
  code fences) are not understood, and a blank line starts the sideboard, as in MTGA exports.

### Accounts and inventory (Phase 4)

Auth: a hosted provider (Supabase Auth preferred, since it sits on Postgres; Clerk or Auth0
also fine). The frontend signs in and sends the provider's JWT in `Authorization: Bearer`;
FastAPI verifies the signature on every request and takes `user_id` from the token. No
cross-site cookies (the frontend is on Vercel, the API elsewhere).

**Sign-in (4b, `app/auth.py`).** Project: `https://sinirxuinwhxuceqvpbr.supabase.co`
(organization notDennis, free plan, created 2026-12-15), set as `SUPABASE_URL`. Not a secret,
and nothing else from Supabase is needed: the backend holds no Supabase key or password.

- Tokens are checked locally with PyJWT against `<SUPABASE_URL>/auth/v1/.well-known/jwks.json`
  (the project signs with ES256). Rules: signature by a published key whose algorithm matches
  the token's (ES256 or RS256 only; `none`, HS256 and legacy shared-secret keys refused, so
  the public key cannot be abused as an HMAC secret); `exp` (30 s leeway) and `iat` present;
  `iss` = `<SUPABASE_URL>/auth/v1`; `aud` and `role` = `authenticated`; `sub` a UUID; not
  `is_anonymous`. Tokens over 8,000 characters are refused unread.
- Keys are cached 10 minutes (Supabase's guidance). An unknown key ID refetches at most
  every 30 s, so a rotated key works on first use and random key IDs cannot make us flood
  Supabase. If Supabase is unreachable we keep the last keys; with none, 503.
- Signed-in routes run: HTTPS rule, per-IP rate limit, then the token check, and take the
  user only from the `current_user` dependency (`CurrentUser`). Failures are 401 with
  `WWW-Authenticate: Bearer` and one fixed message, or 503; the token is never logged,
  stored, or echoed.
- Supabase's Data API (its auto-generated REST access to tables) is **off** for this project,
  and RLS is on for new tables: FastAPI is the only way to the data, and the publishable
  key the frontend will carry opens nothing.

Inventory is per printing, so it needs a `printings` table next to `cards` (which stays one
row per Oracle card). Built in 4a; `db/schema.sql` has the full definition: `scryfall_id` PK,
`oracle_id` (FK to `cards`, `ON DELETE CASCADE`), `set_code` (lowercase, shown uppercase),
`set_name`, `collector_number` (text: "51a", "263★"), `lang`, `released_at`, `rarity`,
`finishes`, `usd`, `usd_foil`, `usd_etched`, `image_uris`; unique on
`(set_code, collector_number)`.

`inventory_items` (built in 4c-1; `db/schema.sql` has the definition): one row per user,
printing, finish, condition and language, with `quantity`, `added_at`, `updated_at`. The
database itself checks every value: finish `nonfoil | foil | etched`, condition
`NM | LP | MP | HP | DMG`, the language list below, quantity 1 to 100,000. `scryfall_id`
references `printings` with `ON DELETE RESTRICT`.

- Adding copies is an upsert that increments `quantity`; removing the last copy deletes the row.
  Removing more than you own is refused (409), never clamped. Adding a finish the printing
  was never made in (a foil of a nonfoil-only printing) is 422.
- Limits per player: 20,000 entries and 100,000 copies per entry (`MAX_ROWS_PER_USER`,
  `MAX_QUANTITY`), so one account cannot fill the free database.
- Value uses the price for the entry's finish (`usd`, `usd_foil` or `usd_etched`); entries
  with no price (Alpha Black Lotus has none on Scryfall) count in `unpriced_entries`, never
  as $0.
- **Language is recorded by the player, not looked up (decided 2026-12-15).** `default_cards`
  holds English printings only (plus cards printed in just one other language), so
  `printings` has one row per set code and collector number, and a French copy points at
  that same row with `language = 'fr'`. Codes are Scryfall's (`en, es, fr, de, it, pt, ja,
  ko, ru, zhs, zht, he, la, grc, ar, sa, ph, qya, tlh`; Quenya and Klingon exist in the
  data), checked by the API and by the database, not trusted from input.
  Known limit: prices and images shown are the English printing's; a foreign copy can be
  worth more or less. Reading Scryfall's all-languages file instead (several times larger)
  is the upgrade path if per-language prices or art ever matter.
- Per-card totals ("do I own Sol Ring?") join `inventory_items -> printings -> cards`.
- `printings` is filled by the existing price pass, which already streams `default_cards`
  (every printing); no new download. Same skip rules as the price pass.
- **Owned printings survive Scryfall removals (decided 2026-12-15).** The sync never deletes
  something a player owns: a printing gone from Scryfall's file is kept while anyone owns a
  copy (`sync_runs` logs `kept_owned`), and so is its card (`prune_missing` skips it). When
  Scryfall reissues a printing under a new id with the same set and number, owned copies
  move to the new id and the old row is deleted (`moved`). This works because the
  set-and-number uniqueness is a `DEFERRABLE INITIALLY DEFERRED` constraint, checked at
  commit, so the sync can insert the new row before deleting the old. `RESTRICT` stays as
  the last line of defense: any other delete of an owned printing fails.
- **CSV import (4c-3).** Two layers, as with decklists: `core/collection_csv.py` turns
  another app's CSV into rows in our vocabulary (pure, no database), and
  `services/collection_import.py` decides which printing each row means and writes.
  - Columns are found by header, spelling and case ignored, under the names ManaBox,
    Moxfield, Deckbox and Archidekt use; comma, semicolon or tab; UTF-8 only (a byte
    order mark is fine; anything else is refused, never guessed). A file needs a Scryfall
    ID column, set code and collector number, or a name column; quantity defaults to 1.
  - Each row uses its strongest identifier and falls back: Scryfall ID, then set code and
    collector number (also right when Scryfall reissued an ID), then name (full name
    before face name, as the validator does), with the set code if the row has one. A name
    counts only when it leaves exactly one card and one printing; otherwise the row is
    reported (`ambiguous_name`, `several_printings`), never guessed, since the printing
    sets the value.
  - Every row is imported, merged with another row of the same entry, or skipped with its
    line, a code and a fixed message: unknown printing (tokens land here), a finish the
    printing never had, bad quantity, finish, condition or language, a proxy, no card at
    all. Counts by reason always; the first 1,000 listed.
  - Preview by default (`dry_run=true`): the whole import runs, the changes are counted
    (added, changed, unchanged, removed), and the transaction rolls back. `mode=replace`
    makes the collection exactly the file, so importing the same export twice changes
    nothing (unchanged entries are not rewritten); `mode=add` adds to it. One transaction,
    one import at a time per player (an advisory lock), and the collection limits hold:
    past 20,000 entries is 409, past 100,000 copies of one entry is 422, and nothing is
    written.
  - The file arrives as the raw request body, not a form upload, so no multipart parser
    is needed; read in chunks and refused past 8 MB, parsed off the event loop.
  - Not stored: misprint, altered, signed, date added.
  - Tests use made-up rows only. A player's real export is their data and never enters
    the repository.
- **CSV export (4c-4).** `write_collection_csv` sits beside the parser in
  `core/collection_csv.py` and uses headers and words the import reads, so an export is also
  a backup: importing it back changes nothing. A cell a spreadsheet would run as a formula
  (starting with `=`, `+`, `-`, `@`, tab or return; "+2 Mace" is a real card) gets a leading
  apostrophe, which the import removes.
- **Purchase prices (4c-5).** An entry stores `paid_usd`, the total for `paid_copies` of its
  copies, the ones with a price of their own (0 is a real price: a gift). Single purchases are not
  kept apart: the average is.
  - **Every other copy counts as from a pack** (Dennis, 2026-12-24): $0.40, 1/15 of a $6 pack
    (`PACK_USD`, `CARDS_PER_PACK`; the site's words are in `lib/pack.ts`, change both together). New,
    imported and older copies alike. `paid_for` in `services/inventory.py` works it out when read, for
    the collection, the dashboard and the daily record; it is never stored or exported, so it
    cannot be mistaken later for what a player typed, and changing it needs no migration.
  - Days recorded before that hold only the typed prices, so "Paid" steps up once in the chart.
  - Gain is today's price minus what was paid. Totals leave out copies without a price today, and
    say how many are counted (`gain_copies`).
  - Removing copies takes unpriced ones first, then priced ones at the average.
  - **Import: cards count as from packs unless the player chooses the file's prices**
    (`prices=pack|file`; Dennis, 2026-12-24). ManaBox fills in the market price of the day for every
    card, which nobody paid. The default, `auto`, reads prices only from our own export, known by
    its header, so a backup still brings them back. Read prices are USD only: another currency or
    an unreadable price is listed in `unused_prices`, and blanks count. Where prices are not read,
    `replace` keeps the ones entries already have.
  - `POST /api/inventory/price/clear` forgets them all ("Set all to pack price").
  - Export: the average, with as many decimals as the exact total needs. An entry with only
    some copies priced becomes two rows, which the import merges; hence the 40,000-row limit.
- Decks saved in `localStorage` are offered for import on first sign-in.

**Least privilege and account deletion (4c-2, `db/schema.sql`).**

- The deployed backend logs in as `mtg_app`, never as the database owner. `mtg_app` may
  read and write our tables of cards, printings, sets, collections and sync runs, add to `legality_changes` (never edit it), set usernames and collection privacy, keep friends, blocks and trades,
  record value history (never delete a player's), make the
  temporary tables the sync uses, read the two browsing views, and nothing else, so on Supabase it cannot read emails or touch accounts in the `auth` schema.
- Row-level security is on for our thirteen tables, locally and on Supabase (which this project
  set to enable it on every new table; without a policy `mtg_app` would see empty tables).
  `mtg_app` has one allow-all policy, since the backend filters by user in SQL; the owner
  bypasses RLS; Supabase's `anon` and `authenticated` roles have no policy and see nothing.
- Deleting an account is the one privileged act: `app_private.delete_account(user_id)`, a
  `SECURITY DEFINER` function owned by the schema owner, with a fixed `search_path` (so a
  caller's look-alike objects cannot run with its rights). It deletes that user's collection
  and, where `auth.users` exists, the user row (Supabase cascades sessions and identities).
  Only `mtg_app` may call it: `PUBLIC`, and Supabase's `anon` and `authenticated` roles, are
  revoked, and `app_private` is not a schema Supabase's Data API exposes.
- Rebuilding the browsing views needs ownership, so the same pattern:
  `app_private.refresh_browse()` (definer, pinned `search_path`, callable by `mtg_app`
  only) refreshes exactly those two views. The views are revoked from `anon` and
  `authenticated` (materialized views have no row-level security).
- Why not Supabase's secret key: it would be a second master key on the server, able to
  create users and mint sign-in links for any of them (account takeover). The database
  route adds no secret beyond the database login the server needs anyway.
- Cost: it relies on Supabase's internal `auth.users` table. One function, and a `--live`
  check at deployment, keep that contained.
- Known limit: Supabase tokens are checked locally, so a deleted user's token stays valid
  until it expires (an hour at most). The frontend signs out at once; a hostile client
  could still add collection rows for the deleted ID in that hour (orphans no one can see).
  If that ever matters: shorten the token lifetime, or check `auth.users` on writes.
- **Phase 6 steps:** run `db/schema.sql` as the owner, then `ALTER ROLE mtg_app LOGIN
  PASSWORD '<new secret>'` once, by hand; the backend's `DATABASE_URL` uses `mtg_app`
  (through the Session pooler). Locally everything still runs as the owner `mtg`.

### Daily sync (Phase 6, `.github/workflows/sync_scryfall.yml`)

- Runs daily at 10:17 UTC, and on demand (Actions tab, "Run workflow", optional force).
  Steps: install with `uv sync --frozen`, run `scripts/ingest_scryfall.py`, then the real-data
  checks (`pytest --live tests/test_live_data.py`) with `LIVE_DB_REQUIRED=1`, so an
  unreachable database fails the job instead of skipping. A failed scheduled run emails the
  repo owner (GitHub's default).
- One secret: `SYNC_DATABASE_URL`, the restricted `mtg_app` login through Supabase's Session
  pooler (GitHub's runners need IPv4). Never the owner login: the job passes
  `--require-login mtg_app`, which checks `session_user` and stops before any download or
  write if it is anyone else. (Found 2026-12-22: the secret had held the owner login since
  2026-12-16, so those syncs did not run as `mtg_app`.) `permissions: contents: read`;
  checkout keeps no token; one run at a time, never cancelled mid-transaction. Third-party
  actions are pinned to full commit SHAs with the version in a comment, so a moved tag
  cannot run new code in a job that holds the secret; upgrade by looking up the new SHA.
- Unchanged Scryfall files mean a ~5 second run that only records the day's values. A full sync is about a
  minute. Scryfall is free; GitHub Actions is free on public repos and well inside the free
  minutes on private ones.
- GitHub disables scheduled workflows in a repo with no activity for 60 days; re-enable on
  the Actions tab. The daily writes should also keep the free Supabase project from pausing
  for inactivity; confirm once it has run a week.
- **Space alarm.** Supabase's free plan allows 500 MB. Every sync logs `database size: N MB`
  (the trend is in the job's log), and the live check `test_database_has_room_to_grow` fails
  the job, so GitHub emails, once the database passes 400 MB (`DB_SIZE_ALERT_MB`). Hosted
  size, 2026-12-22: 381 MB, about 364 MB once three unused indexes are dropped. It rose from
  276 MB in one day, at the first sync with the browsing views, then levelled off: a sync
  changes about 29,000 of 35,000 cards (EDHREC ranks), Postgres writes a new copy of every
  changed row, and tables settle at up to twice their packed size (reproduced on a scratch
  copy: 218, 366, 368, 370 MB over three syncs). In reserve: rebuilding the views without
  `CONCURRENTLY` saves about 50 MB, but uncached card searches wait meanwhile. Collections
  take roughly 250 bytes per entry. To see what uses the space (read-only):
  `scripts/supabase_psql.sh < scripts/database_size.sql`.
- `GET /health` returns 200 `{"status": "ok", "database": "up"}` only if the database answers
  within 2 s, else 503 with no detail; for the host's uptime checks (Phase 6 deployment).
  The answer is reused for 5 seconds.

### Backups (Phase 9b)

Supabase's free plan makes none (checked 2026-12-23; its paid plan does, from $25 a month). So
`.github/workflows/backup_database.yml` makes one a day, free of charge.

- **What is in it** (`services/backup.py`): collections, their value history, usernames, friends, trades, the prices and legality
  changes we recorded, and each player's ID with their email address. Scryfall's data is left out,
  except the cards and printings those rows point to. Never passwords: after losing Supabase itself,
  players sign up again.
- **Where it goes**: a private bucket in our Google project (`infra/backups.tf`), in `us-east1`, where
  the first 5 GB are free. The files are private and this repository is public, so never a GitHub
  artifact, and logs show only the number of rows. Google encrypts what it stores; we add no
  encryption of our own, whose key could be lost.
- **Kept 30 days**, then deleted by Google; the policy lets nobody delete one sooner. So a deleted
  account is in backups for up to 30 days, as the sign-up form and account page say. A restore
  brings back accounts deleted since that backup: delete them again.
- **Least privilege**: the job logs in as `mtg_backup`, which can read what it needs and change
  nothing; only it may call `app_private.backup_accounts()` (ID and email). Its Google account can
  add files to the bucket, and not read, replace or delete any.
- **Proved daily**: each backup is restored into a throwaway database before it is stored, and
  Google's checksum must match ours. No collections or no accounts in it fails the job, since a lost
  permission shows as empty tables. GitHub emails about a failure.
- **Restoring** (`scripts/restore_backup.py`) goes only into an empty database, all or nothing, so it
  cannot overwrite live data. If one collection was damaged and the rest is fine, restore into an
  empty local database and copy that player's rows by hand.
  1. Download a file: `gcloud storage ls gs://<project-id>-backups`, then `gcloud storage cp`.
  2. Practise: `restore_backup.py FILE --practice` (a scratch database, dropped afterwards).
  3. For real: `RESTORE_DATABASE_URL=<owner login> ... restore_backup.py FILE`, then the sync with
     `--force`, which fills in every other card.
  4. In a new Supabase project: set the logins again, and `restore_backup.py --match-accounts` gives
     each returning player, once their email is confirmed, their collection and username.

**One-time setup (by hand):** apply `db/schema.sql`, give `mtg_backup` its login (as for `mtg_app`
below), add the secret `BACKUP_DATABASE_URL` (the sync's URL with that login), run `terraform apply`,
and set the repository variables `GCP_BACKUP_ACCOUNT` and `GCP_BACKUP_BUCKET` from its output.

### Setting up the hosted database

**One-time setup (by hand; needs passwords, so not automated):**

1. Add `SUPABASE_POOLER_HOST` to `.env` (see `.env.example`). Then apply the schema as the
   owner, from the repo root; `scripts/supabase_psql.sh` asks for the owner password:
   ```bash
   scripts/supabase_psql.sh < db/schema.sql
   ```
   Re-running it is safe (the schema is idempotent).
2. Give `mtg_app` its login: run `scripts/supabase_psql.sh` with no input, then at the prompt
   `\password mtg_app` (asks twice; use letters and digits only, so the URL needs no
   encoding; save it in the password manager first), `ALTER ROLE mtg_app LOGIN;`, `\q`.
   Not in the SQL Editor: it keeps query history. To check the new login:
   `SUPABASE_DB_ROLE=mtg_app scripts/supabase_psql.sh`.
3. Add the repository secret `SYNC_DATABASE_URL` (GitHub: Settings, Secrets and variables,
   Actions) = `postgresql://mtg_app.<ref>:<password>@<pooler-host>:5432/postgres?sslmode=require`.
4. Actions tab, `sync_scryfall`, "Run workflow" with force on. The first run loads all 35,000
   cards and 101,000 printings; the live checks then confirm the hosted copy.

### Website (Phase 5, `frontend/`)

Direction (Dennis, 2026-12-23): "a calm, editorial workshop where the card art is the only loud
thing." References: Scryfall (search), Moxfield (deck page), Letterboxd (a wall of covers),
Linear (overall calm), Robinhood (one big value, the gain under it). The theme is in
`src/app/globals.css`: charcoal, or near white in the light theme, one violet accent, brass for the logo only, green and
red for gains, losses and trouble only; Hanken Grotesk throughout. Spacing and
thin lines before boxes. Card art is never cropped, tinted or covered where the artist is named.

- **Themes** (`src/lib/theme.ts`). Dark (charcoal and violet, Dennis, 2026-12-28) unless the player chose light with the button in the
  header, kept in `localStorage` (`deckwright_theme`). A small script in `<head>` sets it before
  anything is drawn. `tests/theme.test.ts` checks every text color on every surface in both
  themes against WCAG AA (4.5 to 1), and the words on violet buttons too.
- **Fades** (`src/lib/fade.ts`): the browser's own view transitions, 320 ms, for the theme, view
  switches and closing a window. None for visitors who prefer reduced motion.
- **Cascade** (2026-12-29, Dennis; `.cascade` in `globals.css`, `app/template.tsx`). On moving to a page its parts
  drop into place from top to bottom, 35 ms apart, 0.8 s in all at most; cards, table rows and dashboard
  panels do the same when they load. Only position and opacity move, which phones draw cheaply. The first page
  shows its parts at once, but for the home page, which always arrives so (2026-12-29). Going back only fades, since it may land in the middle of a long page.
- **Mana symbols** (`src/components/symbols.tsx`) are Scryfall's icons. Dennis chose them over our
  own lettered badges (2026-12-23), knowing Wizards' fan content FAQ lists them as off-limits.
- **Missing pictures** (2026-12-23, `components/card_picture.tsx`, `components/picture.tsx`). If a card's
  picture fails, a plain card is drawn with whatever words the page has: always the name; mana cost,
  type and rules text on the Cards and Decks pages. A failed symbol becomes a lettered badge. Show
  every card picture through `CardPicture`. A picture that is only slow is waited for.

- Next.js static export (TypeScript, Tailwind 4): `npm run build` writes plain files to `out/`.
  Every page is a client page; nothing runs on a server of ours except the API.
- `src/lib/supabase.ts` is used for signing in only. All data goes through `src/lib/api.ts`,
  which adds the sign-in token to each request and turns failures into plain sentences.
  Supabase's own error text is never shown (`auth_message.ts`).
- **Card search** (`src/app/cards/`, `src/lib/card_search.ts`). The search lives in the page's
  address, so it can be bookmarked and survives leaving and coming back; anything unknown in an
  address is dropped, never sent on. Two views: a wall of cards, or a list of every printing with
  its set code, sorted by clicking a column's name (in the API, over the whole list, not just
  the page shown). Card data is asked for without the sign-in token, which it does not need.
- **Home page** (2026-12-28, `components/showcase.tsx`, `lib/showcase.ts`): five real cards, the most played
  spell of each color; one spell at a time to turn through; lists of the most played, the newest printings
  and recent bans. A list without anything in it has no tab. Until the cards arrive, or if they never
  do, our own drawing (`card_fan.tsx`) stands in.
  The same page for everyone since 2026-12-29, but for its top: visitors read what the site is, players
  get a short welcome. The built page holds both; `lib/saved_sign_in.ts` hides the wrong one before the
  first paint, so neither flashes by.
- **Set releases** (2026-12-29, `components/set_timeline.tsx`, `lib/timeline.ts`, `api/sets.py`): the last three
  sets and up to five announced ones on a ruler drawn to scale, each set's symbol and name under its date. The
  chosen one, at first the next to come, shows its date in large type beside its nine dearest cards, four at a time with small arrows beside them. Dennis
  turned down a first version of boxes in a row as looking generated: no boxes here. Names never overlap:
  one that would run into a later set's line stands lower (`drawRuler`). Only releases of their own count:
  `MAIN_TYPES` without a parent set. Left out when the API gives none.
- **Phones** (version 1.6, `components/use_phone.ts` for what CSS alone cannot do). Below 640 px:
  - A player's places are a bar at the bottom (`.places`; up to 768 px, there from the first paint). `--bar` is
    its height: whatever is fixed or sticky at the bottom stands on it. Visitors keep one line at the top.
  - **Rows** (`components/card_row.tsx`) take the table's place in a collection, which opens in them. The Cards page
    has rows, a wall and every printing. The last choice is kept in `localStorage` (`deckwright_view_...`,
    `lib/saved_view.ts`); an address that names a view wins.
  - All filters stay in view, in short lines (four on Cards, five in a collection), each with its name inside it (Dennis turned down a line that
    slides and lists that open from below).
  - Dialogs slide up from the bottom. What must stay in reach goes into the dialog's foot (`onFoot`).
  - A trade is built one side at a time; balance, cash and Send are a sticky bar.
  - Collection, a friend's and the offer page show no quick bar there, having a search of their own.
- **Quick bar** (`components/quick_bar.tsx`): a card search under the header, on every page but Cards,
  which has its own, and sign-in. Pages arrive as described under "Cascade".
- **Price changes this week** (`components/price_shelf.tsx`): two up and two down above the collection, from
  the dashboard's route. Left out when there are none.
- **Suggestions** (2026-12-28, `components/search_box.tsx`, `services/suggestions.py`): every search box
  writes the rest of a name in gray while typing, with no list (Dennis, 2026-12-29). Tab takes it, or a tap on
  the marker in the box; up and down go through the others; Enter keeps the text as typed unless an arrow
  picked a name; Escape puts it away. A name that starts differently follows an arrow (bolt → Lightning Bolt). If they cannot be loaded, the box works without them.
  A code is in no name, so what the server answers for exactly the typed text is shown as it is, and only
  older answers are narrowed (`stillFitting`, 1.7.1). A code is read by `readings` in `core/set_code.py`; "mul33" is split only when the letters stand alone (not "c21263").
- **Filters** are always in view (Dennis, 2026-12-23): beside the results on a wide screen, above
  them on a narrow one. The Cards and Collection pages share them (`components/card_filters.tsx`);
  the Cards page adds the set, by name or code, and "In your collection" for players; the collection adds the set, finish and
  Extras, a friend's finish and "I don't own" (2026-12-29; the condition filter gave way, the API still has it). It says how many copies match and
  their value. Types are a list with room to type any other. A filter in use turns violet. Card walls show one card to a row on a phone.
  Collection pages keep search, filters, order, page and view in the address, as the Cards page does (`readShown`,
  2026-12-29). For a friend's, an order by paid or gain in the address is dropped. Mana value and price are ranges;
  the address keeps `mana` and `price` for the upper end, so older bookmarks still work.
- **Addresses.** A deck is `/decks/?deck=<id>`, and `?deck=new` until there is something to save.
  Signing in returns to the page it was asked from (`?next=`, `src/lib/return_path.ts`), which may
  only be one of this site's own pages, so a link cannot lead a signed-in player elsewhere.
- **Delete all** on the collection page empties the collection after a typed confirmation, and
  offers an export first. It uses `DELETE /api/inventory`; the account and decks stay. **Select**
  picks cards on the wall or table, kept across pages and searches, and deletes just those.
- **Logo**: a ship's wheel (Dennis, 2026-12-23), drawn in `components/wheel.tsx`, `app/icon.svg`
  (browser tab) and the link preview; change all three together.
- **Link preview.** `public/link_preview.png` is the picture chat apps show for a shared link; the
  root layout names it for every page, so no app picks a card instead. Its source is
  `scripts/link_preview.html`.
- **Visit counts** (2026-12-23): Vercel Web Analytics, free on our plan (50,000 visits a month, one
  month of history; past the limit it pauses and never bills). No cookies, and the script comes
  from our own address, so the security policy is unchanged. `components/visit_counter.tsx` sends
  only the page's address: what follows it holds searches, deck ids and one-time sign-in codes.
  Only the published build counts (`NEXT_PUBLIC_ANALYTICS`, set in `vercel.json`), and the bottom
  of every page says so. It must also be enabled in Vercel's dashboard. Do not add custom events:
  they need a paid plan and would carry more than a page's address.
- **Versions** (2026-12-24, `lib/releases.ts`). The list of releases is the one source: its first entry
  is the version at the bottom of every page, which links to `/updates/`, titled Release Notes (Dennis, 2026-12-29). **Every change a player would
  notice adds an entry in the same pull request**, in plain words, grouped as New, Improved and
  Fixed (Dennis, 2026-12-24). A fix says what players saw go wrong. The middle number is for something new,
  the last for fixes and improvements only. `package.json` carries the same number (a unit test compares them).
  Versions before 1.1 were written down afterwards. The plan uses the same numbers: a planned version is
  one middle number, and fixes in between take the last one.
- **Reports.** A small link at the bottom of every page opens a new issue on the public GitHub
  repository (2026-12-23). It needs a GitHub account; reports without one are for later.
- **Decks** (`src/app/decks/`, `src/lib/decks.ts`). The list as typed is saved at every change, in
  `localStorage` under `deckwright_decks` as `{"version": 1, "decks": [...]}`; nothing is sent
  until the player presses Check, or opens a saved deck (checked again then, since bans
  change). The last check is stored with the deck by `oracle_id`, ready for the account import.
  Stored data that cannot be read (damaged, or from a newer version) is moved to
  `deckwright_decks_unreadable` before anything is written, never overwritten. A deck belongs to
  the browser, not the account: signing out leaves it, and the page says where it is kept.
- **Advice from Claude** is off on the published site (2026-12-23) unless it is built with
  `NEXT_PUBLIC_DECK_ADVICE=on`, as the browser tests do, so the code stays tested. While it is
  off, the Decks page deletes any saved key, since the button that removes it is hidden too. The
  API routes stay. When on (`src/components/deck_advice.tsx`, `src/lib/provider_key.ts`), offered for
  a deck that passes the check. The key is in `localStorage` (`deckwright_anthropic_key`) until
  removed or signed out, and only `sendWithKey` in `api.ts` sends it. Nothing is asked of
  Claude without a click, and nothing is retried. Answers are stored with the deck, marked
  with the exact list they are about, and shown only for that list: the player paid for them.
  Accepted upgrades are saved as a new deck; the original is never changed. A suggestions
  answer includes the review it started from, and each added card its `card` details.
- **Browser tests** (`browser_tests/`, Playwright, `npm run test:browser`): the main journeys on
  the built site, security policy on, in the exact Chrome that Playwright's version names
  (`npm run browser` downloads it, once per version; it is separate from anyone's own Chrome). `stand_ins.ts` answers for the API and
  Supabase inside the browser, typed with the site's own types; an unplanned request or browser
  error fails the test. What they cannot show is that the real services still answer that way:
  that takes the live tests in 5d.
- **Safari** (2026-12-29, `npm run test:browser:safari`): the same browser tests in WebKit, the engine of Safari
  and of most browsers on an iPhone. Not a real iPhone: touch, the on-screen keyboard and Apple's own
  additions are untested. Its wording of errors differs between a Mac and
  GitHub's Linux. Its first run found that Safari does not focus a clicked button, so a closed
  window had nowhere to return to; `components/click_focus.tsx` does it for every button.
- **Two players for real** (2026-12-29, `trade_tests/`, `npm run test:trades`; needs Postgres and uv). Ann and
  Ben, in a browser each, become friends, trade and see both collections change. Sign-in tokens, the API and
  the database are the real code: `backend/tests/trade_server.py` serves it as `mtg_app` from
  `mtg_two_players_test`, a database it makes anew each time and only on this machine. It runs with the real
  date, since the API's clock cannot be fixed from a browser, so it checks no dates.
- **Readable tests** (Dennis, 2026-12-30): an assertion says what it means without a key. One value to a line, by
  name; yes-or-no answers are `True` and `False` (`toBe(true)`), never 1 and 0; a number is compared only where it is
  really a count or an amount. `backend/tests/readable.py` has the words for the rest: `Script.FAILED` for an
  exit code, `count(conn, "players")`, `Paid(copies=2, ...)`. On the site, `toBeAbsent()` for what must not be there.
- **Steady tests** (Dennis, 2026-12-23: "as deterministic as possible"). The same code must give the
  same answer on any machine and any day:
  - The clock is fixed: browser tests take place on `NOW` (`stand_ins.ts`), dashboard API tests on
    one `TODAY`. Never the real date in a test.
  - Fades are off, except in the test about them. Nothing is measured or counted the instant after
    a click: use an `expect` that waits, `expect.poll`, or `expectFits`.
  - `page.goto` and `page.reload` wait until our script runs the page (`started` in `stand_ins.ts`): what is
    pressed before that does nothing. A test about that moment, or of a page without scripts, passes `waitUntil`.
  - No retries: a test that passes the second time is a fault to find.
  - After changing browser tests, run `npm run test:browser:slow` (a slower processor, late answers).
    It found a real bug on its first day: a slow sign-out sent players home from wherever they were.
  - `tests.yml` names every tool by its exact version, raised by hand. The test browser's
    version comes with Playwright's, which `package.json` names exactly.
- Settings are `NEXT_PUBLIC_*` values fixed at build time (`frontend/.env.example`). All are
  public, the Supabase publishable key included; a secret never goes there.
- **Security policy.** The browser holds the player's sign-in, so only our scripts and Cloudflare's check may run. A
  static host sends no headers of ours, so `scripts/add_csp.mjs` writes the policy into every
  page after the build: scripts by hash, requests only to the API, Supabase and the leaked
  password lookup, images only
  from Scryfall (`cards.scryfall.io`, and `svgs.scryfall.io` for mana symbols).
  `npm run dev` has no policy; test the built site.
- **CORS.** The API answers browsers only from the exact origins in `ALLOWED_ORIGINS` (unset:
  none; `scripts/dev_server.sh` allows `http://localhost:3000`). No cookies.
- **The check that you are a person** (2026-12-23, `components/human_check.tsx`): Cloudflare Turnstile,
  free, on the three requests a robot could abuse: signing in, signing up and asking for a reset
  link (each sends an email or tests a password; Resend's free plan stops at 100 emails a day).
  - Supabase does the checking. In its source (`internal/api/api.go`) the check guards exactly those
    three of the requests we make; staying signed in, email links, a new password and account
    deletion do not need it. Our API is not involved.
  - A token works once and for five minutes, so every try gets a new one. Nothing shows unless
    Cloudflare wants a click. If the check cannot be made, the form says why,
    with Cloudflare's code. Codes 300 and 600 (it suspects a robot) are given three tries, since its
    widget retries by itself; extensions, VPNs and unusual browser settings cause them. 110200 is an address missing from the widget's hostnames: signing in
    works at `mtgdeckwright.com` and `localhost`, not at Vercel's own addresses (or 127.0.0.1).
  - Cloudflare's script must come from its own address, so the security policy allows
    `challenges.cloudflare.com` for scripts and frames. It is on every page's policy, since moving
    around the site keeps the first page's, but only the sign-in page loads it.
  - The form says that Cloudflare uses the visitor's IP address and browser details. No cookies.
  - Setup order matters: the site key in Vercel (`NEXT_PUBLIC_TURNSTILE_KEY`), then publish, then the
    secret key in Supabase (Authentication, Bot and Abuse Protection). The other way round, nobody can
    sign in. If sign-in ever breaks, switching it off in Supabase restores it at once.
  - `localhost` is one of the widget's hostnames, since the local site uses the real Supabase.
- **A form in the built page** can be sent before our script runs, and then the browser sends it itself, with
  every field in the address. Only the sign-in form is in the built HTML; its button stays disabled until the
  page has started, which holds back Enter too, and what was typed by then is kept (version 1.5.2, found by
  the Safari tests on GitHub's slower machines). Do the same for any form drawn before sign-in is known.
  `SearchBox` likewise takes over what was typed early.
- **Leaked passwords** (2026-12-23, `src/lib/leaked_password.ts`) are refused for a new account and a
  new password. Supabase's own check needs its paid plan, so the browser asks Have I Been Pwned's
  free lookup: it sends five characters of the password's hash, never the password or the whole hash,
  and compares the answers itself. If the lookup is down, the password is accepted. It runs in the
  browser, so it guides honest players and is no lock. The real minimum length, 10, is also set in Supabase.
- **Email links** (2026-12-23) open `/confirm/` (`src/app/confirm/`), in any browser. The code follows
  a `#`, so it reaches no server log, and is used only when the player presses the button: mail
  scanners that open every link would otherwise use it up. The emails are `docs/email_templates/`,
  pasted by hand into Supabase (Authentication, Emails); a unit test checks that their links are ones
  the page reads. Click tracking must stay off in Resend, since it rewrites links.
- Names use underscores; Next.js fixes `page.tsx`, `layout.tsx`, `not-found.tsx` and its configs.

### Publishing the site (Vercel)

Decided 2026-12-22, over GitHub Pages: every Pages project of one account shares an origin, and
so one `localStorage` (a script on another project could read a player's sign-in and Anthropic
key); GitHub advises against Pages for sending passwords; and Pages cannot send our headers.

- Vercel only stores and serves the files in `out/`; nothing of ours runs there. Settings are in
  `frontend/vercel.json`, headers included: HSTS, no framing by other sites, `nosniff`,
  `no-referrer`. The browser tests serve the site with that file's headers.
- Vercel builds each merge to `main`, which the branch ruleset allows only after every check
  passed. `scripts/check_settings.mjs` stops a build whose settings are missing or whose key is
  not the publishable one.
- Pull requests get preview links. Card data and sign-in do not work there on purpose: the API
  and Supabase accept only the real site's address.
- The free plan is for personal, non-commercial use.
- One-time setup: import the repository in Vercel with root directory `frontend` and the four
  required `NEXT_PUBLIC_*` variables of `frontend/.env.example`; put the address Vercel gives in
  `allowed_origins` in `infra/terraform.tfvars` and run `terraform apply`; in Supabase,
  Authentication, URL Configuration, set it as the Site URL and add `<address>/**` as a
  redirect address.
- The domain repeated those last two steps. Its records in Cloudflare are CNAMEs to the target
  Vercel shows, set to "DNS only": proxied, Cloudflare would sit in front of Vercel.

### Deployment (Google Cloud Run)

The API runs as one container on Cloud Run in `us-east4` (Virginia, next to Supabase's
`us-east-1`), at https://mtg-api-pqmvny52hq-uk.a.run.app until a custom domain is added.

- **Container** (`Dockerfile`, `.dockerignore`): Python 3.13 slim, dependencies from
  `uv.lock` only, no uv or build tools in the final image, runs as a non-root user. Base
  images are pinned by digest. uvicorn runs with `--proxy-headers`, so the HTTPS rule sees
  the original scheme; Cloud Run takes traffic only from Google's front end, which ends TLS.
- **Waking up** (measured in the live logs, 2026-12-29): after 15 minutes without a visitor Google stops the
  API, and the next visitor usually waited 19 to 23 seconds for it. Awake, a typical answer takes under 0.3 s. Two causes
  fixed in version 1.4: the Claude library loads only when an AI route is used (`test_startup.py`), and the
  image holds Python's own library compiled. In a container on Dennis's Mac the start went from 1.0 s
  to 0.27 s, and from 4,299 modules to 677; the gain on Google's servers is to be read from the logs.
- **Staying awake** (Dennis, 2026-12-29): a free Cloud Scheduler timer asks for `/health` every 10 minutes
  (`keep_awake` in `infra/main.tf`), about 4,500 requests a month of the 2 million free. Google may still
  restart the API at any time, so a short start keeps mattering.
- **Settings**: `REQUIRE_HTTPS=true`; `TRUSTED_CLIENT_IP_HEADER=x-forwarded-for` (Google
  appends the client's address last; `limits.client_ip` reads the last entry, so whatever a
  client puts earlier in the header is ignored); `SUPABASE_URL`; `DATABASE_URL` from Secret
  Manager (the restricted `mtg_app` login through the Session pooler).
- **Scaling**: 0 to 1 instances. Zero when idle (free; the first request after a quiet
  spell waits a few seconds). At most one, because the rate limiter and audit cache live in
  memory; raise it only after moving them to a shared store. 1 CPU, 512 MiB, billed only
  while handling requests, 40 concurrent requests, 20-minute request timeout (the upgrade
  agent's worst case is 8 Claude calls of up to 2 minutes, plus an audit).
- **Infrastructure as code** (`infra/`, Terraform, Google provider 7.x, state in a Cloud
  Storage bucket): the service, the image registry (keeps the 5 newest images, inside the
  0.5 GB free storage), the secret (empty; its value is added by hand, so it is never in
  Terraform state), two service accounts, keyless deploy access, and a $5 budget alert
  (alerts at 50%, 90%, 100% and forecast 100%; Google has no hard cap). The deploy workflow
  owns the running image; Terraform ignores it, so an apply never rolls the service back.
- **Least privilege.** The runtime account can read its one secret, nothing else. The
  deployer can push to the one registry, update the one service, and run it as the runtime
  account; it cannot read the secret or change permissions.
- **Tests on every pull request** (`.github/workflows/tests.yml`), as seven jobs that run
  side by side: `lint` (ruff), `unit_tests` (every test that needs no database,
  `pytest -m "not db and not live"`), `db_tests` (the rest, against a throwaway Postgres 17,
  `pytest -m db`, with `TEST_DB_REQUIRED=1` so a missing database fails instead of skipping),
  `frontend` (lint, unit tests, build), `browser_tests` (the built site in Chrome, then two players trading against the real API), `safari_tests` (the same in Safari's engine) and
  `terraform` (`fmt` and `validate`). `conftest.py` marks a test `db` automatically when it
  uses the test database, so no list needs keeping up to date. No secrets, so fork pull requests
  run it safely. A branch ruleset on `main` makes the checks required: changes reach `main` only
  through a pull request whose checks passed, and force-pushes and deleting `main` are blocked. Every test runs every time (about 15 seconds), rather
  than guessing which tests a change could affect.
- **Keyless deploys** (`.github/workflows/deploy_api.yml`): on a push to `main` that
  touches the API (or by hand), the same `tests.yml` (reused, not copied) gates a deploy
  job that logs in to Google with GitHub's short-lived OIDC token
  (Workload Identity Federation), builds, pushes, deploys by image digest, and fails unless
  `/health` answers 200. Google accepts the token only from this repository, matched by its
  numeric ID, and only from `refs/heads/main`. No Google key exists anywhere. Actions are
  pinned to commit SHAs, as in the sync job. Its four settings are repository *variables*,
  not secrets: none grants anything by itself.
- **Free allowance** (checked 2026-12-18 on Google's pricing pages; per billing account,
  monthly): Cloud Run 180,000 vCPU-seconds, 360,000 GiB-seconds and 2 million requests;
  Artifact Registry 0.5 GB; Secret Manager 6 secret versions and 10,000 reads.
- Google requires hyphens, not underscores, in service, account, registry and pool names
  (`mtg-api`, `mtg-deployer`); the secret is `mtg_database_url`.

**One-time setup (by hand; needs sign-in and billing, so not automated):**

1. Install the tools: `brew install --cask gcloud-cli`, then
   `brew tap hashicorp/tap && brew install hashicorp/tap/terraform`.
2. In the Google Cloud console, create a project and link a billing account (the free
   allowance still needs one). Then sign in on this machine:
   `gcloud auth login`, `gcloud auth application-default login`, and
   `gcloud config set project <project-id>`, and
   `gcloud auth application-default set-quota-project <project-id>`.
3. Turn on the two APIs Terraform needs before it can read the project, then make the
   state bucket once, private and versioned:
   ```bash
   gcloud services enable cloudresourcemanager.googleapis.com serviceusage.googleapis.com
   gcloud storage buckets create gs://<project-id>-tfstate --location=us-east4 --uniform-bucket-level-access --public-access-prevention
   gcloud storage buckets update gs://<project-id>-tfstate --versioning
   ```
4. In `infra/`: copy `terraform.tfvars.example` to `terraform.tfvars` (git-ignored) and
   fill it in, then create the secret first, because the service will not start without a
   value in it:
   ```bash
   terraform init -backend-config="bucket=<project-id>-tfstate"
   terraform apply -target=google_secret_manager_secret.database_url
   ```
5. Add the database URL (same form as the sync job's `SYNC_DATABASE_URL`). Typed at a
   hidden prompt, so it lands in no file and no shell history:
   ```bash
   read -rs "url?Database URL: " && printf %s "$url" | gcloud secrets versions add mtg_database_url --data-file=- && unset url
   ```
6. `terraform apply` for the rest; it starts Google's placeholder image, so the service
   exists before the first real deploy.
7. Copy `terraform output github_variables` into the repository's Actions variables
   (Settings, Secrets and variables, Actions, Variables; or `gh variable set`).
8. Actions tab, `deploy_api`, "Run workflow" on `main`. It prints the URL when healthy.

### Hosted MCP server (no version yet)

A remote MCP server (Streamable HTTP transport) mounted at `/mcp` on the same FastAPI app,
built with the official `mcp` Python SDK in stateless mode. A player adds the URL as a custom
connector in their Claude app; nothing is installed on their machine. A local (stdio) server
is out of scope: it would make every player clone the repo and run Python.

**It never calls Claude and never sees a key.** No `X-Provider-Key`, no `services/llm/` import;
the player's Claude app is the model. The tools are thin wrappers over services that already
exist, so the web API and MCP share one implementation and one test suite of rules.

Tools (read-only; JSON results; same input limits as the deck routes):

| Tool | Wraps | Auth |
|---|---|---|
| `search_cards` | `services/search.py`; format, identity, budget and exclusions are arguments here, since there is no server-side deck | none |
| `get_cards` | `lookup_cards` + `resolve_entries`: exact names to oracle text, legality, price | none |
| `check_deck` | `check_decklist`: parse, resolve, validate, stats | none |
| `check_changes` | `check_suggestions` (no LLM): a deck plus proposed adds and cuts; returns what passes, what is dropped and why, and the resulting deck's issues | none |
| `get_my_decks`, `get_my_collection` | Phase 4 tables, filtered by the user ID from the verified token | OAuth |

**The guarantee changes.** In our own app the server checks every suggestion before the player
sees it. Here the player's Claude writes the final answer and we cannot force a check on it, so
"never invents cards" becomes a strong habit, not a guarantee. Mitigations: the server's
instructions and every tool description say to propose changes only through `check_changes`
and to name only cards our tools returned; `check_changes` results are written to be quoted
as-is. The site keeps the hard guarantee; the docs for the connector say so plainly.

**Rate limits are not per IP here.** Custom connector traffic from claude.ai arrives from
Anthropic's servers, not the player's machine, so a per-IP limit would throttle every player
together. Public tools get a generous global ceiling plus a per-MCP-session limit; the
personal tools limit per authenticated user. Revisit once real traffic shapes are known.

**Auth for personal tools** follows the MCP authorization spec (OAuth 2.1): the server
publishes protected-resource metadata pointing at our auth provider (Phase 4), and the
player's Claude app runs the sign-in. The user-ID-from-token-only rule applies unchanged.
Accounts exist since Phase 4, so both kinds of tools can be built.

Open questions for build time:
- Which Claude plans allow custom connectors, and any review step for listing in a
  connector directory; check Anthropic's current docs, not memory.
- Whether the auth provider chosen in Phase 4 can act as the OAuth authorization server
  for MCP directly, or needs a thin adapter.

Launch checklist additions: the endpoint is HTTPS only (same rule as the AI routes); tool
errors never echo input; a test drives every tool through an in-process MCP client; a
`--live` test runs `search_cards` and `check_changes` against the real data.

## Repository layout (target)

```
.
├── docs/architecture.md   # this document
├── docker-compose.yml
├── db/schema.sql
├── backend/                 # Python package (FastAPI), managed with uv
│   ├── pyproject.toml
│   ├── app/
│   │   ├── main.py          # FastAPI app, routers
│   │   ├── config.py        # pydantic-settings, reads .env
│   │   ├── db.py            # psycopg3 pool
│   │   ├── core/validator.py
│   │   ├── services/        # search_cards, deck_validation, llm/ (Claude on the user's key)
│   │   ├── api/             # deck routes
│   │   └── mcp/             # later: hosted MCP server, mounted at /mcp
│   └── tests/               # pytest; fixtures are tiny curated JSON, never bulk dumps
├── scripts/                 # ingest_scryfall.py, backup_database.py, restore_backup.py
├── frontend/                # Next.js (TS + Tailwind)
├── Dockerfile               # the API image for Cloud Run
├── infra/                   # Terraform: Cloud Run, registry, secret, keyless deploys, budget
└── .github/workflows/       # tests.yml (every PR), deploy_api.yml, sync_scryfall.yml and backup_database.yml (daily)
```

## Conventions

- Python 3.13, `uv` for deps, `ruff` for lint/format, type hints everywhere, `pytest`.
- DB access: psycopg3 with raw, parameterized SQL for hot paths (search, upsert);
  SQLAlchemy Core is acceptable elsewhere. Never f-string user input into SQL.
- All config from environment (`.env` locally, GitHub Secrets in CI). Never hardcode keys.
- Filenames use underscores (`ingest_scryfall.py`, `deck_viewer.tsx`), no hyphens or camelCase.
  Exception: files whose names are fixed by a tool (`docker-compose.yml`, `package.json`,
  `Dockerfile`, Terraform's `main.tf`), and cloud resource names where Google allows only
  hyphens (`mtg-api`).
- No em dashes anywhere (code, comments, docs, commit messages).
- LLM outputs are untrusted: parse with Pydantic, validate, and drop what fails.
- Tests for anything deterministic (parser, validator, hashing, field mapping) before wiring LLMs.
- Never commit data: bulk JSON, DB dumps, `.env`. The `.gitignore` blocks `*.json` by default and
  re-includes only named config files; add new exceptions there deliberately.

## Local dev

```bash
cp .env.example .env          # DATABASE_URL, plus SUPABASE_URL for sign-in; no API keys
docker compose up -d          # Postgres 17 on localhost:5433, schema auto-applied
docker compose down -v        # wipe the DB volume (schema reapplies on next up)

uv sync --project backend                                        # install Python deps
uv run --project backend python scripts/ingest_scryfall.py       # delta sync + price pass
uv run --project backend python scripts/ingest_scryfall.py --force --skip-prices  # no prices/printings
uv run --project backend python scripts/ingest_scryfall.py --allow-mass-removal  # after checking a refused run

cd frontend && npm install && npm run dev   # the website on :3000 (cp .env.example .env.local first)
cd frontend && npm run browser              # the test browser, once per Playwright version
cd frontend && npm run test:browser         # the site's main journeys in Chrome (builds it first)
cd frontend && npm run test:browser:slow    # the same on a simulated slow machine
cd frontend && npm run browser:safari       # Safari's engine, once per Playwright version
cd frontend && npm run test:browser:safari  # the browser tests in it
cd frontend && npm run test:trades          # two players trade, against the real API and a throwaway database

scripts/dev_server.sh          # database up if needed, then the API on :8010 with --reload
                               # (MTG_API_PORT=8020 for another port; Ctrl+C stops the API)
uv run --project backend uvicorn app.main:app --app-dir backend --port 8010 --reload  # same, by hand
#   -> http://localhost:8010/docs is the auto-generated API explorer; to try the AI routes,
#      put your own Anthropic key in the X-Provider-Key header (it is never stored)

cd backend && uv run pytest      # DB tests use <db>_test next to DATABASE_URL; skipped if DB is down
cd backend && uv run pytest -m "not db and not live"   # only the tests that need no database
cd backend && uv run pytest --live   # also checks the real ingested DB (read-only); after ingests
cd backend && uv run pytest --live --cov=app --cov-report=term-missing   # 99% on 2026-12-15
cd backend && uv run ruff check . ../scripts && uv run ruff format . ../scripts
```

Test suites (`backend/tests/`):

| File | Covers | Needs |
|---|---|---|
| `test_scryfall_mapping.py` | field mapping, hashing, skip rules | nothing |
| `test_startup.py` | the Claude library is not loaded when the API starts | nothing |
| `test_cors.py` | only the configured website origins may call the API from a browser | nothing |
| `test_config.py` | Claude model tiers: defaults and per-tier env overrides | nothing |
| `test_audit.py` | audit stats, deck hash, card-name cleaning, cache LRU and expiry | nothing |
| `test_search_text.py` | words, quoted phrases and accents in what a player types | nothing |
| `test_set_code.py` | reading a search as a set code, with or without a number | nothing |
| `test_limits.py` | rate-limit windows, buckets, memory sweep | nothing |
| `test_suggestion_check.py` | every rule for suggested adds and cuts, budget, validator re-check loop | nothing |
| `test_suggest_api.py` | `/deck/suggest` end to end: real searches with server filters, loop cap and forced final round, bad tool calls, audit reuse, failures, sentinel key | test DB |
| `test_deck_api.py` | `/deck/validate`, `/deck/analyze` with Anthropic faked at HTTP: key rules, no fallback, sentinel never logged, every failure mapping, limits (X-Forwarded-For read from the right), HTTPS | test DB |
| `test_decklist_parser.py` | every decklist format, sections, errors | nothing |
| `test_validator.py` | name resolution and every format rule, hand-built cards | nothing |
| `test_ingest_db.py` | upsert, errata detection, pruning, price pass, printings sync (resync, prune guard, renumbering, cascade), owned printings kept, copies moved to reissued printings, legality changes recorded (bans, restrictions; not new cards, other updates or added formats; pruned with the card) | test DB |
| `test_legality_api.py` | a card's status in every format and its history, recent changes (window, format, limit), 404s, 422s without echo, listings carry every status | test DB |
| `test_sets_api.py` | which sets are on the timeline and in what order, a set's dearest cards, the `set=` filter, the list of sets matched without rewriting and short ones refused | test DB |
| `test_printings_api.py` | `/api/printings` lookup, a card's printings, the printings listing (reprints as rows, per-printing price, rarity and filters, every column's sort both ways, paging, totals), 404s, 422s, rate limit | test DB |
| `test_auth.py` | every token rule, forged and tampered tokens, `alg: none`, HS256 key confusion, key caching, rotation, refetch cap, Supabase down (keys made in the test, `fake_supabase.py`) | nothing |
| `test_account_api.py` | `/api/me`: user from the token only, usernames (changed once a year, old ones held, unique even when asked at once, refused without echo), no route sends another player's email, 401/503, HTTPS, rate limit, tokens never logged, docs Authorize box | test DB |
| `test_friends_api.py` | asking, accepting, declining, cancelling, removing; a blocked player cannot tell; third players change nothing; the limit on requests; both asking at once; a friend's collection open to friends of that moment only, closed when private, and without what was paid; no IDs or addresses in any answer; deleted accounts | test DB |
| `test_trades_api.py` | each player's view of an offer, prices kept beside today's, back and forth by revision, cards that must be owned, private collections, strangers and former friends, expiry, limits, an acceptance and a change at once; agreed cards set aside; swaps all or nothing, with what the cards cost, full collections, and two trades finishing at once | test DB |
| `test_trade_speed.py` | the largest trade (50 cards a side, two collections of 20,000 entries): each step under half a second; `-s` prints the times | test DB |
| `test_backup.py` | a backup comes back exactly and holds no passwords; a restore refuses a database with data and damaged files; what `mtg_backup` may do; accounts matched by confirmed email only; both scripts | test DB |
| `test_privileges.py` | as `mtg_app`: cannot read or delete Supabase users, can do its own work (sync included), can call `delete_account` and `refresh_browse`, read the browsing views, and record but never edit legality changes; other roles cannot; both functions' `search_path` is pinned; deleting removes only that user and their sessions | test DB |
| `test_inventory_api.py` | collection routes with two signed-in players: add, remove, limits, values, search, paging, every column's sort both ways, every filter, per-card holdings, deleting chosen entries, delete-all, isolation between players; CSV import: preview writes nothing, replace is idempotent, add, merging, every identifier fallback and skip reason, limits leave the collection untouched, other players untouched, bad files refused without echo; CSV export: imports back unchanged, restores an emptied collection, own cards only; purchase prices: averages, gains, partly priced entries, removal, correction, import and export | test DB |
| `test_collection_csv.py` | the CSV translator: ManaBox mapping, header spellings and delimiters, finish, condition and language words, every row problem with its line, row and encoding limits; export and import keep every finish, condition and language, no cell can run as a formula; prices read safely and exact totals survive an export | nothing |
| `test_value_history.py` | saved totals equal the collection page's, one row a day, latest totals kept, zeros after emptying, weekly prices, thinning over 70 weeks, reissued printings, account deletion, `mtg_app` permissions, recorded on new, unchanged and failed syncs, a recording failure fails the run | test DB |
| `test_dashboard_api.py` | recorded days only, every division of the value adds up to it, averages, concentration, top cards and buys, movers by finish and period, no far older price used, isolation between players | test DB |
| `test_ingest_cli.py` | the ingest script end to end with Scryfall faked over HTTP; real cards shown by a memorabilia printing kept; mass-removal refusal and override, any login but the required one refused before anything happens, database size logged every run, browsing views rebuilt | test DB |
| `test_deck_validation_db.py` | name lookup SQL, parse -> resolve -> validate | test DB |
| `test_search.py` | query syntax, all vs target, name weighting, every filter, bad input | test DB |
| `test_api.py` | every `/api/cards` filter, sort, page, 422, injection, `/health` (database up and down), `/` | test DB |
| `test_live_data.py` | real Scryfall data: meld, basics, names, search finds the staples, printings (count, unique codes, cheapest price), cards shown by memorabilia printings present, memorabilia-only objects absent, database under the size alarm, every collection recorded (daily job only); `LIVE_DB_REQUIRED=1` turns an unreachable DB into a failure | `--live` |
| `test_repo_hygiene.py` | no `"name 2.py"` duplicates (sync-service leftovers) in `app/`, `tests/` or `scripts/` | nothing |

A `--live` failure after an ingest usually means Scryfall's data changed shape (as the
`prepare` layout did); fix the code, then add a hand-built unit test for the new case.

**Keep the repo out of iCloud.** Since 2026-12-16 it lives at
`~/Developer/projects/mtg_deckbuilder`, which iCloud does not sync. Until then it sat in
`~/Documents` under iCloud's "Desktop & Documents" sync, which cost two days of oddities:
iCloud marked files in `.venv` hidden and "dataless" (Python 3.13+ skips hidden `.pth`
files, breaking uv's editable install), and left `"name 2.py"` copies whenever git rewrote a
file (14 on 2026-12-15, which pytest silently ran as 73 extra tests; one duplicate folder
imported as an empty package and broke Starlette's test client). The `.venv.nosync` symlink
workaround is gone; `backend/.venv` is a normal uv environment again (`uv sync --project
backend`). `test_repo_hygiene.py` stays as a guard: it fails, listing any `"name 2.py"` copy
in `app/`, `tests/` or `scripts/`; check each against its original (`git hash-object`)
before deleting. `scripts/` still puts `backend/` on `sys.path` itself.

Test fixtures live in `backend/tests/scryfall_samples.py` as Python dicts (not JSON). Escape
Scryfall's em dashes in type lines are built from `DASH = chr(0x2014)` (ruff format rewrote
`\u2014` escapes into literal em dashes, which breaks the house rule).
