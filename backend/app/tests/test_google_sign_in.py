"""Sign in with Google. A key pair made here stands in for Google's; tokens
signed by anything else, or for another app, must be refused."""
from datetime import datetime, timedelta, timezone

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from httpx import AsyncClient
from jose import jwk, jwt

from app.config.settings import settings
from app.services import google_auth

CLIENT_ID = "archiai-test.apps.googleusercontent.com"


def _key_pair():
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = private.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    ).decode()
    return pem, {**jwk.construct(pem, "RS256").public_key().to_dict(), "kid": "k1"}


GOOGLE_PEM, GOOGLE_JWK = _key_pair()


@pytest.fixture(autouse=True)
def google(monkeypatch):
    async def keys():
        return {"k1": GOOGLE_JWK}

    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", CLIENT_ID)
    monkeypatch.setattr(google_auth, "_fetch_keys", keys)
    monkeypatch.setattr(google_auth, "_keys", {})


def _token(pem: str = GOOGLE_PEM, **claims) -> str:
    return jwt.encode({
        "iss": "https://accounts.google.com", "aud": CLIENT_ID, "sub": "google-1",
        "email": "asha@gmail.com", "email_verified": True, "name": "Asha",
        "exp": datetime.now(timezone.utc) + timedelta(hours=1), **claims,
    }, pem, algorithm="RS256", headers={"kid": "k1"})


async def _sign_in(client: AsyncClient, **claims):
    return await client.post("/api/auth/google", json={"credential": _token(**claims)})


async def test_first_sign_in_creates_the_account_and_the_next_one_finds_it(client: AsyncClient):
    first = await _sign_in(client)
    assert first.status_code == 200
    assert first.json()["user"]["has_password"] is False
    me = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {first.json()['access_token']}"})
    assert me.json()["email"] == "asha@gmail.com"
    # The account follows Google's id, not the address.
    again = await _sign_in(client, email="asha.new@gmail.com")
    assert again.json()["user"]["id"] == first.json()["user"]["id"]


@pytest.mark.parametrize("claims", [
    {"aud": "another-app"}, {"iss": "https://evil.example"}, {"email_verified": False},
    {"exp": datetime(2020, 1, 1, tzinfo=timezone.utc)}, {"pem": _key_pair()[0]},
])
async def test_tokens_not_meant_for_us_are_refused(client: AsyncClient, claims):
    assert (await _sign_in(client, **claims)).status_code == 401


async def test_unsigned_token_is_refused(client: AsyncClient):
    head, body, _ = _token().split(".")
    assert (await client.post("/api/auth/google", json={"credential": f"{head}.{body}."})).status_code == 401


async def test_whoever_registered_the_address_first_is_locked_out_when_its_owner_arrives(client: AsyncClient):
    login = {"email": "Asha@gmail.com", "password": "password123"}
    squatter = (await client.post("/api/auth/register", json={**login, "name": "Someone"})).json()
    owner = await _sign_in(client)
    assert owner.json()["user"]["id"] == squatter["user"]["id"]
    assert (await client.post("/api/auth/login", json=login)).status_code == 401
    assert (await client.post("/api/auth/refresh", json={"refresh_token": squatter["refresh_token"]})).status_code == 401

    # The owner can add a password of their own, without a current one.
    headers = {"Authorization": f"Bearer {owner.json()['access_token']}"}
    assert (await client.post("/api/auth/password", json={"new_password": "my-own-pass"}, headers=headers)).status_code == 200
    assert (await client.post("/api/auth/login", json={**login, "password": "my-own-pass"})).status_code == 200
    # From then on the current one is asked for.
    assert (await client.post("/api/auth/password", json={"new_password": "another-one"}, headers=headers)).status_code == 400


async def test_address_google_does_not_run_cannot_take_over_an_account(client: AsyncClient):
    login = {"email": "ravi@example.com", "password": "password123"}
    await client.post("/api/auth/register", json={**login, "name": "Ravi"})
    assert (await _sign_in(client, email="ravi@example.com")).status_code == 409
    assert (await client.post("/api/auth/login", json=login)).status_code == 200


async def test_options_say_whether_google_is_set_up(client: AsyncClient, monkeypatch):
    assert (await client.get("/api/auth/options")).json() == {"google_client_id": CLIENT_ID}
    monkeypatch.setattr(settings, "GOOGLE_CLIENT_ID", "")
    assert (await client.get("/api/auth/options")).json() == {"google_client_id": None}
    assert (await _sign_in(client)).status_code == 503
