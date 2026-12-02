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
                connection.execute("DELETE FROM teachers")
        self.client_context = TestClient(app)
        self.client = self.client_context.__enter__()
        self.mailer_patcher = patch("accounts.routes.send_verification_email")
        self.send_email = self.mailer_patcher.start()

    def tearDown(self):
        self.mailer_patcher.stop()
        self.client_context.__exit__(None, None, None)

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

        response = self.login()

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["code"], "email_not_verified")
        self.assertNotIn(services.SESSION_COOKIE, self.client.cookies)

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
        self.assertEqual(self.login(email="nobody@gmail.com").status_code, 401)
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


if __name__ == "__main__":
    unittest.main()
