
"""came from outside source made use of FastAPI mailer functionality"""
"""builds the verification and password reset emails"""

import logging
import os
import smtplib
from email.message import EmailMessage
from html import escape
from pathlib import Path

from dotenv import load_dotenv


load_dotenv(Path(__file__).resolve().parent.parent / ".env")

logger = logging.getLogger("uvicorn.error")

GREEN = "#3d7a61"
FOREST = "#2e4a3f"
INK = "#1f2a25"
SAGE_LIGHT = "#cbded3"
SAGE_SOFT = "#eef4f0"
FONT = "Poppins, system-ui, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"


def frontend_link(path, token):
    frontend_url = os.getenv("FRONTEND_URL", "http://localhost:5173").rstrip("/")
    return f"{frontend_url}/{path}?token={token}"


def verification_link(token):
    return frontend_link("verify-email", token)


def password_reset_link(token):
    return frontend_link("reset-password", token)


def render_html(name, paragraphs, button_label, link, footnote):
    body = "".join(
        f'<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:{INK};">'
        f"{escape(paragraph)}</p>"
        for paragraph in paragraphs
    )
    safe_link = escape(link, quote=True)
    return f"""\
<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background:{SAGE_SOFT};font-family:{FONT};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{SAGE_SOFT};padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid {SAGE_LIGHT};border-radius:8px;overflow:hidden;">
<tr><td style="background:{SAGE_LIGHT};padding:20px 32px;font-family:{FONT};font-size:26px;font-weight:600;color:{INK};letter-spacing:0.2px;">EduBuild</td></tr>
<tr><td style="padding:32px;font-family:{FONT};">
<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:{INK};">Hi {escape(name)},</p>
{body}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;">
<tr><td style="background:{GREEN};border-radius:6px;">
<a href="{safe_link}" style="display:inline-block;padding:12px 24px;font-family:{FONT};font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;">{escape(button_label)}</a>
</td></tr>
</table>
<p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:{INK};">If the button doesn't work, copy this link into your browser:</p>
<p style="margin:0 0 24px;font-size:14px;line-height:1.5;word-break:break-all;"><a href="{safe_link}" style="color:{FOREST};">{escape(link)}</a></p>
<p style="margin:0;font-size:14px;line-height:1.5;color:{INK};">{escape(footnote)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
"""


def build_email(to_address, subject, name, paragraphs, button_label, link, footnote):
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = os.getenv("SMTP_FROM") or os.getenv("SMTP_USERNAME", "")
    message["To"] = to_address
    text_body = "\n\n".join(paragraphs)
    message.set_content(f"Hi {name},\n\n{text_body}\n\n{link}\n\n{footnote}\n")
    message.add_alternative(
        render_html(name, paragraphs, button_label, link, footnote), subtype="html"
    )
    return message


def build_verification_email(to_address, name, link):
    return build_email(
        to_address,
        "Verify your EduBuild email",
        name,
        [
            "Thanks for signing up for EduBuild. "
            "Confirm your email address to activate your account."
        ],
        "Verify my email",
        link,
        "The link expires in 24 hours. "
        "If you didn't create an EduBuild account, you can ignore this email.",
    )


def build_password_reset_email(to_address, name, link):
    return build_email(
        to_address,
        "Reset your EduBuild password",
        name,
        ["We got a request to reset the password for your EduBuild account."],
        "Reset my password",
        link,
        "The link expires in 1 hour. "
        "If you didn't request to reset your password, you can ignore this email.",
    )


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


def deliver(message, to_address, link, kind):
    host = os.getenv("SMTP_HOST")
    if not host:
        logger.warning(
            "SMTP_HOST is not set, so no email was sent. %s link for %s: %s",
            kind,
            to_address,
            link,
        )
        return
    try:
        send_message(message, host)
    except (smtplib.SMTPException, OSError):
        logger.exception("Could not send the %s email to %s", kind.lower(), to_address)


def send_verification_email(to_address, name, token):
    link = verification_link(token)
    deliver(build_verification_email(to_address, name, link), to_address, link, "Verification")


def send_password_reset_email(to_address, name, token):
    link = password_reset_link(token)
    deliver(
        build_password_reset_email(to_address, name, link), to_address, link, "Password reset"
    )
