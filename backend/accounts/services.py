
"""came from outside source made use of FastAPI mailer functionality"""
"""builds the verification and password reset emails"""

import base64
import hashlib
import hmac
import re
import secrets
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone

from database import connect


SESSION_COOKIE = "edubuild_session"
SESSION_LIFETIME = timedelta(days=7)
VERIFICATION_TOKEN_LIFETIME = timedelta(hours=24)
PASSWORD_RESET_TOKEN_LIFETIME = timedelta(hours=1)
RESEND_COOLDOWN = timedelta(seconds=60)

MAX_NAME_LENGTH = 150
MAX_EMAIL_LENGTH = 254
MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 256

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$")

SCRYPT_N = 2**14
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_LENGTH = 64


class EmailTakenError(Exception):
    pass


def now():
    return datetime.now(timezone.utc)


def timestamp(moment):
    return moment.isoformat(timespec="microseconds")


def normalize_email(email):
    email = email.strip().lower()
    if len(email) > MAX_EMAIL_LENGTH or not EMAIL_PATTERN.match(email):
        return None
    return email


def hash_password(password):
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode(),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_LENGTH,
    )
    return "$".join(
        [
            "scrypt",
            str(SCRYPT_N),
            str(SCRYPT_R),
            str(SCRYPT_P),
            base64.b64encode(salt).decode(),
            base64.b64encode(digest).decode(),
        ]
    )


def verify_password(password, stored_hash):
    try:
        algorithm, n, r, p, salt, expected = stored_hash.split("$")
        salt = base64.b64decode(salt)
        expected = base64.b64decode(expected)
        n, r, p = int(n), int(r), int(p)
    except ValueError:
        return False
    if algorithm != "scrypt":
        return False
    digest = hashlib.scrypt(
        password.encode(), salt=salt, n=n, r=r, p=p, dklen=len(expected)
    )
    return hmac.compare_digest(digest, expected)


def hash_token(token):
    return hashlib.sha256(token.encode()).hexdigest()


def public_teacher(teacher):
    return {"id": teacher["id"], "name": teacher["name"], "email": teacher["email"]}


def find_teacher_by_email(email):
    with closing(connect()) as connection:
        return connection.execute(
            "SELECT * FROM teachers WHERE email = ?", (email,)
        ).fetchone()


def register_teacher(name, email, password):
    password_hash = hash_password(password)
    with closing(connect()) as connection:
        with connection:
            existing = connection.execute(
                "SELECT id, is_verified FROM teachers WHERE email = ?", (email,)
            ).fetchone()
            if existing is not None:
                if existing["is_verified"]:
                    raise EmailTakenError
                connection.execute(
                    "UPDATE teachers SET name = ?, password_hash = ? WHERE id = ?",
                    (name, password_hash, existing["id"]),
                )
                return existing["id"]
            try:
                cursor = connection.execute(
                    """
                    INSERT INTO teachers (name, email, password_hash, created_at)
                    VALUES (?, ?, ?, ?)
                    """,
                    (name, email, password_hash, timestamp(now())),
                )
            except sqlite3.IntegrityError as error:
                raise EmailTakenError from error
            return cursor.lastrowid


def valid_password_length(password):
    return MIN_PASSWORD_LENGTH <= len(password) <= MAX_PASSWORD_LENGTH


def create_verification_token(teacher_id):
    token = secrets.token_urlsafe(32)
    created_at = now()
    with closing(connect()) as connection:
        with connection:
            connection.execute(
                "DELETE FROM email_verification_tokens WHERE expires_at <= ?",
                (timestamp(created_at),),
            )
            connection.execute(
                """
                INSERT INTO email_verification_tokens
                    (token_hash, teacher_id, created_at, expires_at)
                VALUES (?, ?, ?, ?)
                """,
                (
                    hash_token(token),
                    teacher_id,
                    timestamp(created_at),
                    timestamp(created_at + VERIFICATION_TOKEN_LIFETIME),
                ),
            )
    return token


def verification_sent_recently(teacher_id):
    with closing(connect()) as connection:
        row = connection.execute(
            """
            SELECT 1 FROM email_verification_tokens
            WHERE teacher_id = ? AND created_at > ?
            """,
            (teacher_id, timestamp(now() - RESEND_COOLDOWN)),
        ).fetchone()
    return row is not None


def verify_email_token(token):
    with closing(connect()) as connection:
        with connection:
            row = connection.execute(
                """
                SELECT teacher_id FROM email_verification_tokens
                WHERE token_hash = ? AND expires_at > ?
                """,
                (hash_token(token), timestamp(now())),
            ).fetchone()
            if row is None:
                return False
            connection.execute(
                "UPDATE teachers SET is_verified = 1 WHERE id = ?",
                (row["teacher_id"],),
            )
            connection.execute(
                "DELETE FROM email_verification_tokens WHERE teacher_id = ?",
                (row["teacher_id"],),
            )
    return True


def create_password_reset_token(teacher_id):
    token = secrets.token_urlsafe(32)
    created_at = now()
    with closing(connect()) as connection:
        with connection:
            connection.execute(
                "DELETE FROM password_reset_tokens WHERE expires_at <= ?",
                (timestamp(created_at),),
            )
            connection.execute(
                """
                INSERT INTO password_reset_tokens
                    (token_hash, teacher_id, created_at, expires_at)
                VALUES (?, ?, ?, ?)
                """,
                (
                    hash_token(token),
                    teacher_id,
                    timestamp(created_at),
                    timestamp(created_at + PASSWORD_RESET_TOKEN_LIFETIME),
                ),
            )
    return token


def password_reset_sent_recently(teacher_id):
    with closing(connect()) as connection:
        row = connection.execute(
            """
            SELECT 1 FROM password_reset_tokens
            WHERE teacher_id = ? AND created_at > ?
            """,
            (teacher_id, timestamp(now() - RESEND_COOLDOWN)),
        ).fetchone()
    return row is not None


def reset_password(token, new_password):
    password_hash = hash_password(new_password)
    with closing(connect()) as connection:
        with connection:
            row = connection.execute(
                """
                SELECT teacher_id FROM password_reset_tokens
                WHERE token_hash = ? AND expires_at > ?
                """,
                (hash_token(token), timestamp(now())),
            ).fetchone()
            if row is None:
                return False
            teacher_id = row["teacher_id"]
            connection.execute(
                "UPDATE teachers SET password_hash = ? WHERE id = ?",
                (password_hash, teacher_id),
            )
            connection.execute(
                "DELETE FROM password_reset_tokens WHERE teacher_id = ?", (teacher_id,)
            )
            connection.execute("DELETE FROM sessions WHERE teacher_id = ?", (teacher_id,))
    return True


def update_teacher_name(teacher_id, name):
    with closing(connect()) as connection:
        with connection:
            connection.execute(
                "UPDATE teachers SET name = ? WHERE id = ?", (name, teacher_id)
            )
            return connection.execute(
                "SELECT * FROM teachers WHERE id = ?", (teacher_id,)
            ).fetchone()


def delete_teacher(teacher):
    with closing(connect()) as connection:
        with connection:
            connection.execute(
                "DELETE FROM games_gamerecord WHERE username = ?", (teacher["email"],)
            )
            connection.execute("DELETE FROM teachers WHERE id = ?", (teacher["id"],))


def create_session(teacher_id):
    token = secrets.token_urlsafe(32)
    current_time = now()
    with closing(connect()) as connection:
        with connection:
            connection.execute(
                "DELETE FROM sessions WHERE expires_at <= ?",
                (timestamp(current_time),),
            )
            connection.execute(
                "INSERT INTO sessions (token_hash, teacher_id, expires_at) VALUES (?, ?, ?)",
                (
                    hash_token(token),
                    teacher_id,
                    timestamp(current_time + SESSION_LIFETIME),
                ),
            )
    return token


def delete_session(token):
    with closing(connect()) as connection:
        with connection:
            connection.execute(
                "DELETE FROM sessions WHERE token_hash = ?", (hash_token(token),)
            )


def current_teacher(request):
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    with closing(connect()) as connection:
        return connection.execute(
            """
            SELECT teachers.* FROM sessions
            JOIN teachers ON teachers.id = sessions.teacher_id
            WHERE sessions.token_hash = ? AND sessions.expires_at > ?
                AND teachers.is_verified = 1
            """,
            (hash_token(token), timestamp(now())),
        ).fetchone()
