import logging
import os
import smtplib
from email.message import EmailMessage
from pathlib import Path

from dotenv import load_dotenv


load_dotenv(Path(__file__).resolve().parent.parent / ".env")

logger = logging.getLogger("uvicorn.error")


def verification_link(token):
    frontend_url = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")
    return f"{frontend_url}/verify-email?token={token}"


def build_verification_email(to_address, name, link):
    message = EmailMessage()
    message["Subject"] = "Verify your EduBuild email"
    message["From"] = os.getenv("SMTP_FROM") or os.getenv("SMTP_USERNAME", "")
    message["To"] = to_address
    message.set_content(
        f"Hi {name},\n\n"
        "Thanks for signing up for EduBuild. Confirm your email address by opening this link:\n\n"
        f"{link}\n\n"
        "The link expires in 24 hours. If you didn't create an EduBuild account, you can ignore this email.\n"
    )
    return message


def send_message(message, host):
    port = int(os.getenv("SMTP_PORT", "587"))
    username = os.getenv("SMTP_USERNAME")
    password = os.getenv("SMTP_PASSWORD")
    if port == 465:
        server = smtplib.SMTP_SSL(host, port, timeout=15)
    else:
        server = smtplib.SMTP(host, port, timeout=15)
    with server:
        if port != 465 and os.getenv("SMTP_STARTTLS", "true").lower() == "true":
            server.starttls()
        if username:
            server.login(username, password or "")
        server.send_message(message)


def send_verification_email(to_address, name, token):
    link = verification_link(token)
    host = os.getenv("SMTP_HOST")
    if not host:
        logger.warning(
            "SMTP_HOST is not set, so no email was sent. Verification link for %s: %s",
            to_address,
            link,
        )
        return
    try:
        send_message(build_verification_email(to_address, name, link), host)
    except (smtplib.SMTPException, OSError):
        logger.exception("Could not send the verification email to %s", to_address)
