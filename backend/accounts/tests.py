"""Tests for account setup. Makes sure that registration, login, email verification, 
password reset and account settings works. Made by Mia"""

import sqlite3
import tempfile
import unittest
from contextlib import closing
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import database
from accounts import services
from main import app


EMAIL = "teacher@gmail.com"
PASSWORD = "correct-horse-battery"


class AccountTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp_directory = tempfile.TemporaryDirectory()
        cls.database_path_patcher = patch.object(
            database, "DATABASE_PATH", Path(cls.temp_directory.name) / "test.sqlite3"
        )
        cls.database_path_patcher.start()
        database.initialize_database()

    @classmethod
    def tearDownClass(cls):
        cls.database_path_patcher.stop()
        cls.temp_directory.cleanup()

    def setUp(self):
        with closing(sqlite3.connect(database.DATABASE_PATH)) as connection:
            with connection:
                connection.execute("DELETE FROM sessions")
                connection.execute("DELETE FROM email_verification_tokens")
                connection.execute("DELETE FROM password_reset_tokens")
                connection.execute("DELETE FROM games_gamerecord")
                connection.execute("DELETE FROM teachers")
        self.client_context = TestClient(app)
        self.client = self.client_context.__enter__()
        self.mailer_patcher = patch("accounts.routes.send_verification_email")
        self.send_email = self.mailer_patcher.start()
        self.reset_mailer_patcher = patch("accounts.routes.send_password_reset_email")
        self.send_reset_email = self.reset_mailer_patcher.start()

    def tearDown(self):
        self.reset_mailer_patcher.stop()
        self.mailer_patcher.stop()
        self.client_context.__exit__(None, None, None)

    def register_and_verify(self, **kwargs):
        self.register(**kwargs)
        self.client.post("/api/auth/verify-email/", json={"token": self.last_token()})

    def last_reset_token(self):
        return self.send_reset_email.call_args.args[2]

    def register(self, name="Mia", email=EMAIL, password=PASSWORD):
        return self.client.post(
            "/api/auth/register/",
            json={"name": name, "email": email, "password": password},
        )

    def login(self, email=EMAIL, password=PASSWORD):
        return self.client.post(
            "/api/auth/login/", json={"email": email, "password": password}
        )

    def last_token(self):
        return self.send_email.call_args.args[2]

    def teacher_row(self):
        with closing(database.connect()) as connection:
            return connection.execute(
                "SELECT * FROM teachers WHERE email = ?", (EMAIL,)
            ).fetchone()

    def test_register_sends_verification_and_starts_unverified(self):
        response = self.register(email="  Teacher@Gmail.com ")

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["status"], "success")
        self.send_email.assert_called_once()
        self.assertEqual(self.send_email.call_args.args[:2], (EMAIL, "Mia"))
        self.assertEqual(self.teacher_row()["is_verified"], 0)

    def test_login_is_refused_until_email_is_verified(self):
        self.register()
        self.send_email.reset_mock()

        response = self.login()

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "email_not_verified")
        self.assertNotIn(services.SESSION_COOKIE, self.client.cookies)
        self.send_email.assert_not_called()

    def test_login_with_unregistered_email_says_no_account(self):
        response = self.login(email="nobody@gmail.com")

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["code"], "account_not_found")
        self.send_email.assert_not_called()

    def test_verified_teacher_can_log_in_and_out(self):
        self.register()
        verify = self.client.post(
            "/api/auth/verify-email/", json={"token": self.last_token()}
        )
        self.assertEqual(verify.status_code, 200)

        response = self.login(email="TEACHER@gmail.com")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["teacher"]["email"], EMAIL)

        me = self.client.get("/api/auth/me/")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["teacher"]["name"], "Mia")

        self.client.post("/api/auth/logout/")
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_verification_token_works_only_once(self):
        self.register()
        token = self.last_token()

        first = self.client.post("/api/auth/verify-email/", json={"token": token})
        second = self.client.post("/api/auth/verify-email/", json={"token": token})
        unknown = self.client.post("/api/auth/verify-email/", json={"token": "nope"})

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 400)
        self.assertEqual(unknown.status_code, 400)

    def test_expired_verification_token_is_rejected(self):
        self.register()
        token = self.last_token()
        later = services.now() + services.VERIFICATION_TOKEN_LIFETIME + timedelta(seconds=1)

        with patch("accounts.services.now", return_value=later):
            response = self.client.post("/api/auth/verify-email/", json={"token": token})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.teacher_row()["is_verified"], 0)

    def test_invalid_registration_details_are_rejected(self):
        for name, email, password in [
            ("Mia", "not-an-email", PASSWORD),
            ("Mia", "teacher@localhost", PASSWORD),
            ("Mia", EMAIL, "short"),
            ("   ", EMAIL, PASSWORD),
        ]:
            with self.subTest(email=email, password=password, name=name):
                response = self.register(name=name, email=email, password=password)
                self.assertEqual(response.status_code, 400)
        self.send_email.assert_not_called()

    def test_verified_email_cannot_register_again(self):
        self.register()
        self.client.post("/api/auth/verify-email/", json={"token": self.last_token()})

        response = self.register(name="Someone Else")

        self.assertEqual(response.status_code, 409)

    def test_unverified_email_can_register_again_with_new_password(self):
        self.register(password="first-password")
        self.register(password="second-password")
        self.client.post("/api/auth/verify-email/", json={"token": self.last_token()})

        self.assertEqual(self.login(password="first-password").status_code, 401)
        self.assertEqual(self.login(password="second-password").status_code, 200)

    def test_wrong_password_and_hashed_storage(self):
        self.register()
        self.client.post("/api/auth/verify-email/", json={"token": self.last_token()})

        self.assertEqual(self.login(password="wrong-password").status_code, 401)
        stored = self.teacher_row()["password_hash"]
        self.assertTrue(stored.startswith("scrypt$"))
        self.assertNotIn(PASSWORD, stored)

    def test_resend_respects_cooldown_and_hides_unknown_emails(self):
        self.register()
        self.send_email.reset_mock()

        soon = self.client.post("/api/auth/resend-verification/", json={"email": EMAIL})
        self.send_email.assert_not_called()

        later = services.now() + services.RESEND_COOLDOWN + timedelta(seconds=1)
        with patch("accounts.services.now", return_value=later):
            again = self.client.post(
                "/api/auth/resend-verification/", json={"email": EMAIL}
            )
        self.send_email.assert_called_once()

        unknown = self.client.post(
            "/api/auth/resend-verification/", json={"email": "nobody@gmail.com"}
        )
        self.assertEqual(soon.json(), unknown.json())
        self.assertEqual(again.json(), unknown.json())

    def test_forgot_password_resets_password_and_ends_sessions(self):
        self.register_and_verify()
        self.login()

        response = self.client.post("/api/auth/forgot-password/", json={"email": EMAIL})
        self.assertEqual(response.status_code, 200)
        self.send_reset_email.assert_called_once()
        token = self.last_reset_token()

        reset = self.client.post(
            "/api/auth/reset-password/",
            json={"token": token, "password": "brand-new-password"},
        )
        self.assertEqual(reset.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.assertEqual(self.login().status_code, 401)
        self.assertEqual(self.login(password="brand-new-password").status_code, 200)
        stored = self.teacher_row()["password_hash"]
        self.assertTrue(stored.startswith("scrypt$"))
        self.assertNotIn("brand-new-password", stored)

        again = self.client.post(
            "/api/auth/reset-password/",
            json={"token": token, "password": "another-password"},
        )
        self.assertEqual(again.status_code, 400)

    def test_forgot_password_for_unknown_email_sends_nothing(self):
        response = self.client.post(
            "/api/auth/forgot-password/", json={"email": "nobody@gmail.com"}
        )

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["code"], "account_not_found")
        self.send_reset_email.assert_not_called()

    def test_expired_reset_token_and_short_password_are_rejected(self):
        self.register_and_verify()
        self.client.post("/api/auth/forgot-password/", json={"email": EMAIL})
        token = self.last_reset_token()

        short = self.client.post(
            "/api/auth/reset-password/", json={"token": token, "password": "short"}
        )
        later = services.now() + services.PASSWORD_RESET_TOKEN_LIFETIME + timedelta(seconds=1)
        with patch("accounts.services.now", return_value=later):
            expired = self.client.post(
                "/api/auth/reset-password/",
                json={"token": token, "password": "brand-new-password"},
            )

        self.assertEqual(short.status_code, 400)
        self.assertEqual(expired.status_code, 400)
        self.assertEqual(self.login().status_code, 200)

    def test_delete_account_needs_password_and_removes_teacher(self):
        self.register_and_verify()
        self.login()

        wrong = self.client.post(
            "/api/auth/delete-account/", json={"password": "wrong-password"}
        )
        self.assertEqual(wrong.status_code, 401)
        self.assertIsNotNone(self.teacher_row())

        response = self.client.post("/api/auth/delete-account/", json={"password": PASSWORD})
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(self.teacher_row())
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.assertEqual(self.login().json()["code"], "account_not_found")

    def test_logged_in_teacher_can_change_name(self):
        self.register_and_verify()
        self.login()

        blank = self.client.post("/api/auth/update-name/", json={"name": "   "})
        response = self.client.post("/api/auth/update-name/", json={"name": "  Ms. Fisher "})

        self.assertEqual(blank.status_code, 400)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["teacher"]["name"], "Ms. Fisher")
        self.assertEqual(self.client.get("/api/auth/me/").json()["teacher"]["name"], "Ms. Fisher")

    def test_change_name_requires_login(self):
        response = self.client.post("/api/auth/update-name/", json={"name": "Someone"})

        self.assertEqual(response.status_code, 401)

    def test_delete_account_requires_login(self):
        response = self.client.post("/api/auth/delete-account/", json={"password": PASSWORD})

        self.assertEqual(response.status_code, 401)


if __name__ == "__main__":
    unittest.main()
