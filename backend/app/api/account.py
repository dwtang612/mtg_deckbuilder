"""Signed-in routes (Phase 4). Every one takes the user from `current_user` and nowhere else.

Order on each request, cheapest first: HTTPS rule, per-IP rate limit, then the token check.
"""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field

from app.api.limits import free_rate_limit, require_https
from app.auth import SIGN_IN_REQUIRED, AuthError, AuthUser, verify_token
from app.config import get_settings
from app.db import get_pool
from app.services import trades

# auto_error=False: our own dependency decides the status and message, and /docs still shows
# an Authorize box for pasting a Supabase access token.
sign_in_docs = HTTPBearer(
    auto_error=False,
    scheme_name="SupabaseSignIn",
    description="A Supabase access token (the frontend sends it after sign-in).",
)


def current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Security(sign_in_docs)],
) -> AuthUser:
    """The signed-in user, from a verified Supabase access token; 401 or 503 otherwise."""
    try:
        settings = get_settings()
        if credentials is None and settings.supabase_url:
            raise SIGN_IN_REQUIRED
        token = credentials.credentials if credentials else ""
        return verify_token(token, settings.supabase_url)
    except AuthError as exc:
        headers = {"WWW-Authenticate": "Bearer"} if exc.status == 401 else None
        raise HTTPException(exc.status, exc.message, headers=headers) from None


CurrentUser = Annotated[AuthUser, Depends(current_user)]

router = APIRouter(
    tags=["account"], dependencies=[Depends(require_https), Depends(free_rate_limit)]
)


_PLAYER = """SELECT username, CASE WHEN free_on > today THEN free_on END AS locked_until
    FROM players, LATERAL (SELECT (now() AT TIME ZONE 'UTC')::date AS today,
                                  (changed_on + interval '1 year')::date AS free_on) d
    WHERE user_id = %s"""


@router.get("/api/me")
def me(user: CurrentUser) -> dict[str, Any]:
    """You: your username (null until you choose one), the day you may next change it (null: now),
    how many friend requests and trade offers await your answer, and your own email address, which
    comes from your token. No route ever returns another player's address: our database does
    not hold them."""
    with get_pool().connection() as conn:
        row = conn.execute(_PLAYER, (user.id,)).fetchone()
        waiting = conn.execute(
            "SELECT count(*) AS n FROM friendships f WHERE addressee = %s AND accepted_at IS NULL"
            " AND NOT EXISTS (SELECT 1 FROM blocks"
            "                 WHERE blocker = f.addressee AND blocked = f.requester)",
            (user.id,),
        ).fetchone()["n"]
        offers = trades.waiting(conn, user.id)
    return {
        "user_id": str(user.id),
        "email": user.email,
        "username": row["username"] if row else None,
        "username_locked_until": row["locked_until"] if row else None,
        "friend_requests": waiting,
        "trade_offers": offers,
    }


# Names that would pass for ours. Compared without underscores or capitals.
RESERVED = frozenset(
    "admin administrator deckwright help mod moderator mtgdeckwright null official owner staff"
    " support system undefined".split()
)


class UsernameRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: Annotated[str, Field(pattern=r"^[A-Za-z0-9_]{3,20}$")]


@router.post("/api/me/username")
def set_username(body: UsernameRequest, user: CurrentUser) -> dict[str, Any]:
    """Choose the name other players see, or change it, at most once a year: 3 to 20 letters,
    digits or underscores, unique whatever the capitals. 409 if it is not available or it is too
    soon. Your old name stays yours until your next change, so nobody can pass for you."""
    name = body.username
    with get_pool().connection() as conn:
        # One at a time (names change rarely), so nobody slips into a name between the check
        # and the write. The unique index would stop two equal names, not a previous one.
        conn.execute("SELECT pg_advisory_xact_lock(hashtext('usernames'))")
        mine = conn.execute(_PLAYER, (user.id,)).fetchone()
        if mine is None or mine["username"] != name:  # the same name again uses nothing up
            if mine and mine["locked_until"]:
                raise HTTPException(409, "You can change your username once a year.")
            taken = conn.execute(
                "SELECT 1 FROM players WHERE user_id <> %s"
                " AND lower(%s) IN (lower(username), lower(previous_username))",
                (user.id, name),
            ).fetchone()
            if taken or name.replace("_", "").lower() in RESERVED:
                raise HTTPException(409, "That username is not available. Try another.")
            conn.execute(
                "UPDATE players SET previous_username = username, username = %s,"
                " changed_on = (now() AT TIME ZONE 'UTC')::date WHERE user_id = %s"
                if mine
                else "INSERT INTO players (username, user_id) VALUES (%s, %s)",
                (name, user.id),
            )
            mine = conn.execute(_PLAYER, (user.id,)).fetchone()
    return {"username": mine["username"], "username_locked_until": mine["locked_until"]}


CONFIRM_DELETE = "delete-my-account"


@router.delete("/api/me")
def delete_account(
    user: CurrentUser,
    confirm: Annotated[str, Query(description=f'Must be "{CONFIRM_DELETE}"')],
) -> dict[str, Any]:
    """Delete your account: your collection, username, friends and sign-in. Cannot be undone.

    One call to `app_private.delete_account`, the only privileged act the backend has, with
    the user ID from your verified token. `account_deleted` is false where there is no
    Supabase user table (local development) or the account was already gone. The token you
    used stays valid until it expires (an hour at most), so the frontend signs out at once.
    """
    if confirm != CONFIRM_DELETE:
        raise HTTPException(400, f"Add ?confirm={CONFIRM_DELETE} to delete your account.")
    with get_pool().connection() as conn:
        row = conn.execute(
            "SELECT deleted_entries, account_deleted FROM app_private.delete_account(%s)",
            (user.id,),
        ).fetchone()
    return {"deleted_entries": row["deleted_entries"], "account_deleted": row["account_deleted"]}
