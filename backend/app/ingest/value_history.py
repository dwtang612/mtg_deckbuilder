"""What collections and owned cards were worth, saved by the daily sync (Phase 8a).

Scryfall publishes only today's prices, so a day not recorded is lost: charts can show only
what was saved here. Collection totals are kept for good, one row per player per day. Prices
of owned printings are for finding gainers and losers: weekly for two months, then one a
month up to 13 months, because a year of weekly prices for 15 players would not fit
Supabase's free 500 MB.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import psycopg

from app.services.inventory import paid_for

WEEKLY_DAYS = 63  # older than this, only the first record of each month stays


@dataclass
class HistoryStats:
    collections: int = 0  # players whose totals were saved for the day
    prices: int = 0  # printings whose weekly price was saved
    thinned: int = 0  # older price records removed


def record_history(conn: psycopg.Connection, today: date) -> HistoryStats:
    """Save the day's totals and the week's prices, together or not at all.

    Safe to repeat: a second run on one day updates that day's totals and adds no prices.
    """
    params = {"today": today, "weekly_days": WEEKLY_DAYS}
    with conn.transaction():
        return HistoryStats(
            collections=conn.execute(_SAVE_TOTALS, params).rowcount,
            prices=conn.execute(_SAVE_PRICES, params).rowcount,
            thinned=conn.execute(_THIN_PRICES, params).rowcount,
        )


# The same sums as the collection page (services/inventory.py, list_collection); a test holds
# them together. A player whose collection is now empty but who has a history gets a row of
# zeros: an emptied collection is not the same as a day we failed to record.
_SAVE_TOTALS = f"""
INSERT INTO collection_values AS saved (user_id, day, value_usd, paid_usd, gain_usd, gain_copies,
                                        copies, cards, unpriced_entries)
SELECT player.user_id, %(today)s, coalesce(sum(quantity * price), 0), coalesce(sum(paid_usd), 0),
       sum(quantity * price - paid_usd),
       coalesce(sum(quantity) FILTER (WHERE price IS NOT NULL), 0),
       coalesce(sum(quantity), 0), count(DISTINCT oracle_id),
       count(*) FILTER (WHERE mine.user_id IS NOT NULL AND price IS NULL)
FROM (SELECT user_id FROM inventory_items UNION SELECT user_id FROM collection_values) AS player
LEFT JOIN (
    SELECT i.user_id, p.oracle_id, i.quantity, {paid_for("i")} AS paid_usd,
           CASE i.finish WHEN 'foil' THEN p.usd_foil WHEN 'etched' THEN p.usd_etched
                ELSE p.usd END AS price
    FROM inventory_items i JOIN printings p USING (scryfall_id)
) AS mine ON mine.user_id = player.user_id
GROUP BY player.user_id
ON CONFLICT (user_id, day) DO UPDATE SET
    value_usd = EXCLUDED.value_usd, paid_usd = EXCLUDED.paid_usd, gain_usd = EXCLUDED.gain_usd,
    gain_copies = EXCLUDED.gain_copies, copies = EXCLUDED.copies, cards = EXCLUDED.cards,
    unpriced_entries = EXCLUDED.unpriced_entries
"""

# Once per calendar week (from Monday) for each printing someone owns, on the day the sync
# first sees it owned that week. No price at all is not recorded: there is nothing to compare.
# The latest day is looked up card by card on purpose: as NOT EXISTS, Postgres compared every
# owned card with every price of the week when its statistics were a week old (17 s, not 0.1).
_SAVE_PRICES = """
INSERT INTO owned_prices (scryfall_id, day, usd, usd_foil, usd_etched)
SELECT p.scryfall_id, %(today)s, p.usd, p.usd_foil, p.usd_etched
FROM printings p
WHERE EXISTS (SELECT 1 FROM inventory_items i WHERE i.scryfall_id = p.scryfall_id)
  AND coalesce(p.usd, p.usd_foil, p.usd_etched) IS NOT NULL
  AND coalesce((SELECT max(o.day) FROM owned_prices o WHERE o.scryfall_id = p.scryfall_id),
               '-infinity') < date_trunc('week', %(today)s::timestamp)::date
"""

_THIN_PRICES = """
DELETE FROM owned_prices o
WHERE o.day < (%(today)s::date - interval '13 months')::date
   OR (o.day < %(today)s::date - %(weekly_days)s::int
       AND EXISTS (SELECT 1 FROM owned_prices first WHERE first.scryfall_id = o.scryfall_id
                   AND first.day < o.day
                   AND first.day >= date_trunc('month', o.day::timestamp)::date))
"""
