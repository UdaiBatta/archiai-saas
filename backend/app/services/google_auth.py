"""Sign in with Google: check the ID token the browser got from Google.

The token is signed by Google for this app's client ID. Nothing in it is
trusted before the signature, audience, issuer and expiry are checked.
"""
import time
from dataclasses import dataclass

import httpx
from fastapi import HTTPException
from jose import JWTError, jwt

from app.config.settings import settings

_KEYS_URL = "https://www.googleapis.com/oauth2/v3/certs"
_ISSUERS = ("https://accounts.google.com", "accounts.google.com")
_KEYS_MAX_AGE_S = 3600
_keys: dict[str, dict] = {}
_keys_read_at = 0.0


@dataclass(frozen=True)
class GoogleIdentity:
    sub: str  # Google's permanent id for the account; emails can change hands
    email: str
    name: str
    # Google itself runs this mailbox (Gmail or Workspace), so whoever signed
    # in owns the address today.
    owns_email: bool


async def _fetch_keys() -> dict[str, dict]:
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(_KEYS_URL)
        response.raise_for_status()
    return {key["kid"]: key for key in response.json()["keys"]}


async def _signing_key(kid: str | None) -> dict | None:
    global _keys, _keys_read_at
    age = time.monotonic() - _keys_read_at
    # Google rotates keys: an unknown one is looked up again, but not more than
    # once a minute, so made-up tokens cannot flood Google with requests.
    if not _keys or age > _KEYS_MAX_AGE_S or (kid not in _keys and age > 60):
        try:
            _keys = await _fetch_keys()
        except (httpx.HTTPError, KeyError, ValueError):
            raise HTTPException(status_code=503, detail="Google sign-in is not available right now. Please try again.")
        _keys_read_at = time.monotonic()
    return _keys.get(kid or "")


async def verify_google_credential(credential: str) -> GoogleIdentity:
    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Google sign-in is not set up.")
    refused = HTTPException(status_code=401, detail="Google sign-in failed. Please try again.")
    try:
        key = await _signing_key(jwt.get_unverified_header(credential).get("kid"))
        if key is None:
            raise refused
        claims = jwt.decode(
            credential, key, algorithms=["RS256"], audience=settings.GOOGLE_CLIENT_ID, issuer=_ISSUERS,
            options={"verify_at_hash": False, "require_exp": True, "require_sub": True},
        )
    except JWTError:
        raise refused
    email = str(claims.get("email") or "")
    if not email or claims.get("email_verified") is not True:
        raise HTTPException(status_code=401, detail="Your Google account has no verified email address.")
    return GoogleIdentity(
        sub=claims["sub"],
        email=email,
        name=str(claims.get("name") or email.split("@")[0])[:100],
        owns_email=email.lower().endswith("@gmail.com") or bool(claims.get("hd")),
    )
