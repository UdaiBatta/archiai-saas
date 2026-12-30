from passlib.context import CryptContext

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def hash_password(plain: str) -> str:
    return pwd_context.hash(plain)


# Stored for accounts that sign in with Google only: no password matches it.
NO_PASSWORD = "!"


def verify_password(plain: str, hashed: str) -> bool:
    return hashed != NO_PASSWORD and pwd_context.verify(plain, hashed)
