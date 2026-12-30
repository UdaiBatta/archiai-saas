import hashlib
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.schemas.auth import (
    AuthResponse,
    ChangePasswordRequest,
    LoginRequest,
    RefreshResponse,
    RegisterRequest,
    UpdateProfileRequest,
    UserOut,
)
from app.services.google_auth import verify_google_credential
from app.utils.hashing import NO_PASSWORD, hash_password, verify_password
from app.utils.jwt import (
    TOKEN_TYPE_REFRESH,
    create_access_token,
    create_refresh_token,
    decode_access_token,
    decode_token,
)


def _hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


async def _issue_refresh_token(db: AsyncSession, user_id: str) -> str:
    """Mint a refresh token and persist only its hash (revocable grant)."""
    token, expires_at = create_refresh_token(user_id)
    db.add(
        RefreshToken(
            user_id=user_id,
            token_hash=_hash_refresh_token(token),
            expires_at=expires_at,
        )
    )
    await db.commit()
    return token


async def _signed_in(db: AsyncSession, user: User) -> AuthResponse:
    return AuthResponse(
        access_token=create_access_token(user.id),
        refresh_token=await _issue_refresh_token(db, user.id),
        user=UserOut.model_validate(user),
    )


async def _revoke_sessions(db: AsyncSession, user_id: str) -> None:
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=datetime.now(timezone.utc))
    )


async def register_user(db: AsyncSession, data: RegisterRequest) -> AuthResponse:
    result = await db.execute(select(User).where(User.email == data.email))
    if result.scalar_one_or_none() is not None:
        raise HTTPException(status_code=409, detail="Email already registered")

    user = User(
        email=data.email,
        hashed_password=hash_password(data.password),
        name=data.name,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    return await _signed_in(db, user)


async def login_user(db: AsyncSession, data: LoginRequest) -> AuthResponse:
    result = await db.execute(select(User).where(User.email == data.email))
    user = result.scalar_one_or_none()

    if user is None or not verify_password(data.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    return await _signed_in(db, user)


async def login_with_google(db: AsyncSession, credential: str) -> AuthResponse:
    """Sign in with Google, creating the account on first use."""
    google = await verify_google_credential(credential)
    by_sub = select(User).where(User.google_sub == google.sub)
    user = await db.scalar(by_sub)
    if user is None:
        user = await db.scalar(select(User).where(func.lower(User.email) == google.email.lower()).limit(1))
        if user is None:
            user = User(email=google.email, name=google.name, hashed_password=NO_PASSWORD, google_sub=google.sub)
            db.add(user)
        elif user.google_sub is not None or not google.owns_email:
            raise HTTPException(
                status_code=409,
                detail="An account with this email already exists. Sign in with your password instead.",
            )
        else:
            # Registration never checked who owns this address, so the password
            # may be a stranger's: anyone could have signed up with it first.
            # The proven owner takes the account, and a new password is set in
            # Settings.
            user.google_sub = google.sub
            user.hashed_password = NO_PASSWORD
            await _revoke_sessions(db, user.id)
        try:
            await db.commit()
        except IntegrityError:
            # The same first sign-in, sent twice: the other request made the account.
            await db.rollback()
            user = await db.scalar(by_sub)
            if user is None:
                raise HTTPException(status_code=409, detail="Could not sign in with Google. Please try again.")
        await db.refresh(user)
    return await _signed_in(db, user)


async def _get_active_refresh_token(db: AsyncSession, token: str) -> RefreshToken:
    """Decode + look up a refresh token, rejecting invalid/expired/revoked ones."""
    try:
        decode_token(token, expected_type=TOKEN_TYPE_REFRESH)
    except ValueError:
        raise HTTPException(status_code=401, detail="Invalid refresh token")

    result = await db.execute(
        select(RefreshToken).where(RefreshToken.token_hash == _hash_refresh_token(token))
    )
    record = result.scalar_one_or_none()
    if record is None or record.revoked_at is not None:
        raise HTTPException(status_code=401, detail="Invalid refresh token")

    # SQLite (tests) round-trips DateTime as tz-naive; treat naive as UTC so the
    # comparison works on both SQLite and Postgres.
    expires_at = record.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= datetime.now(timezone.utc):
        raise HTTPException(status_code=401, detail="Invalid refresh token")
    return record


async def refresh_access_token(db: AsyncSession, token: str) -> RefreshResponse:
    """Rotate a refresh token: revoke the presented one, issue a fresh pair."""
    record = await _get_active_refresh_token(db, token)
    record.revoked_at = datetime.now(timezone.utc)
    await db.flush()

    access = create_access_token(record.user_id)
    new_refresh = await _issue_refresh_token(db, record.user_id)
    return RefreshResponse(access_token=access, refresh_token=new_refresh)


async def revoke_refresh_token(db: AsyncSession, token: str | None) -> None:
    """Best-effort revoke on logout. A missing/already-invalid token is a no-op
    so logout is always safe to call."""
    if not token:
        return
    result = await db.execute(
        select(RefreshToken).where(RefreshToken.token_hash == _hash_refresh_token(token))
    )
    record = result.scalar_one_or_none()
    if record is not None and record.revoked_at is None:
        record.revoked_at = datetime.now(timezone.utc)
        await db.commit()


async def _user_from_token(db: AsyncSession, token: str) -> User:
    try:
        user_id = decode_access_token(token)
    except ValueError:
        raise HTTPException(status_code=401, detail="Not authenticated")

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()

    if user is None:
        raise HTTPException(status_code=401, detail="Not authenticated")

    return user


async def get_current_user(db: AsyncSession, token: str) -> UserOut:
    return UserOut.model_validate(await _user_from_token(db, token))


async def update_profile(db: AsyncSession, token: str, data: UpdateProfileRequest) -> UserOut:
    user = await _user_from_token(db, token)
    user.name = data.name
    await db.commit()
    await db.refresh(user)
    return UserOut.model_validate(user)


async def change_password(db: AsyncSession, token: str, data: ChangePasswordRequest) -> AuthResponse:
    """Change the password and sign out every other session: all of the user's
    refresh tokens are revoked, and this session gets a fresh pair."""
    user = await _user_from_token(db, token)
    if user.has_password and not verify_password(data.current_password, user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    user.hashed_password = hash_password(data.new_password)
    await _revoke_sessions(db, user.id)
    await db.commit()
    return await _signed_in(db, user)
