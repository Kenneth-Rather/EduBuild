
"""EduBuild and outside libraries, handles the authentication routes"""

import os

from fastapi import APIRouter, BackgroundTasks, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from accounts import services
from accounts.mailer import send_password_reset_email, send_verification_email


router = APIRouter(prefix="/auth")


class RegisterBody(BaseModel):
    name: str
    email: str
    password: str


class LoginBody(BaseModel):
    email: str
    password: str


class EmailBody(BaseModel):
    email: str


class TokenBody(BaseModel):
    token: str


class ResetPasswordBody(BaseModel):
    token: str
    password: str


class PasswordBody(BaseModel):
    password: str


class NameBody(BaseModel):
    name: str


def error_response(message, status_code, code=None):
    content = {"status": "error", "message": message}
    if code:
        content["code"] = code
    return JSONResponse(status_code=status_code, content=content)


def password_length_error():
    return error_response(
        f"Passwords must be {services.MIN_PASSWORD_LENGTH} to "
        f"{services.MAX_PASSWORD_LENGTH} characters long.",
        400,
    )


def account_error(teacher):
    if teacher is None:
        return error_response(
            "There is no account associated with this email address.",
            404,
            code="account_not_found",
        )
    if not teacher["is_verified"]:
        return error_response(
            "This email address hasn't been verified yet. Open the link we emailed "
            "you when you registered, or register again to get a new link.",
            403,
            code="email_not_verified",
        )
    return None


def secure_cookies():
    return os.getenv("COOKIE_SECURE", "false").lower() == "true"


def clear_session_cookie(response):
    response.delete_cookie(
        services.SESSION_COOKIE,
        httponly=True,
        samesite="lax",
        secure=secure_cookies(),
        path="/",
    )


@router.post("/register/")
def register(body: RegisterBody, background_tasks: BackgroundTasks):
    name = body.name.strip()
    email = services.normalize_email(body.email)
    if not name or len(name) > services.MAX_NAME_LENGTH:
        return error_response(
            f"Please enter your name (up to {services.MAX_NAME_LENGTH} characters).", 400
        )
    if email is None:
        return error_response("Please enter a valid email address.", 400)
    if not services.valid_password_length(body.password):
        return password_length_error()

    try:
        teacher_id = services.register_teacher(name, email, body.password)
    except services.EmailTakenError:
        return error_response("An account with this email already exists.", 409)

    token = services.create_verification_token(teacher_id)
    background_tasks.add_task(send_verification_email, email, name, token)
    return JSONResponse(
        status_code=201,
        content={
            "status": "success",
            "message": "Check your email for a link to verify your account.",
        },
    )


@router.post("/verify-email/")
def verify_email(body: TokenBody):
    if not services.verify_email_token(body.token):
        return error_response(
            "This verification link is invalid or has expired. "
            "Register again to get a new one.",
            400,
        )
    return {"status": "success", "message": "Your email is verified. You can now log in."}


@router.post("/resend-verification/")
def resend_verification(body: EmailBody, background_tasks: BackgroundTasks):
    email = services.normalize_email(body.email)
    teacher = services.find_teacher_by_email(email) if email else None
    if (
        teacher is not None
        and not teacher["is_verified"]
        and not services.verification_sent_recently(teacher["id"])
    ):
        token = services.create_verification_token(teacher["id"])
        background_tasks.add_task(
            send_verification_email, teacher["email"], teacher["name"], token
        )
    return {
        "status": "success",
        "message": "If that account still needs verifying, a new link is on its way.",
    }


@router.post("/login/")
def login(body: LoginBody):
    email = services.normalize_email(body.email)
    teacher = services.find_teacher_by_email(email) if email else None
    error = account_error(teacher)
    if error is not None:
        return error
    if not services.verify_password(body.password, teacher["password_hash"]):
        return error_response("That password is incorrect.", 401, code="wrong_password")

    token = services.create_session(teacher["id"])
    response = JSONResponse(
        content={"status": "success", "teacher": services.public_teacher(teacher)}
    )
    response.set_cookie(
        services.SESSION_COOKIE,
        token,
        max_age=int(services.SESSION_LIFETIME.total_seconds()),
        httponly=True,
        samesite="lax",
        secure=secure_cookies(),
        path="/",
    )
    return response


@router.post("/logout/")
def logout(request: Request):
    token = request.cookies.get(services.SESSION_COOKIE)
    if token:
        services.delete_session(token)
    response = JSONResponse(content={"status": "success"})
    clear_session_cookie(response)
    return response


@router.post("/forgot-password/")
def forgot_password(body: EmailBody, background_tasks: BackgroundTasks):
    email = services.normalize_email(body.email)
    if email is None:
        return error_response("Please enter a valid email address.", 400)
    teacher = services.find_teacher_by_email(email)
    error = account_error(teacher)
    if error is not None:
        return error
    if not services.password_reset_sent_recently(teacher["id"]):
        token = services.create_password_reset_token(teacher["id"])
        background_tasks.add_task(
            send_password_reset_email, teacher["email"], teacher["name"], token
        )
    return {
        "status": "success",
        "message": "Check your email for a link to reset your password.",
    }


@router.post("/reset-password/")
def reset_password(body: ResetPasswordBody):
    if not services.valid_password_length(body.password):
        return password_length_error()
    if not services.reset_password(body.token, body.password):
        return error_response(
            "This password reset link is invalid or has expired. "
            "Request a new one from the log in page.",
            400,
        )
    return {
        "status": "success",
        "message": "Your password has been reset. You can now log in.",
    }


@router.post("/update-name/")
def update_name(body: NameBody, request: Request):
    teacher = services.current_teacher(request)
    if teacher is None:
        return error_response("You are not logged in.", 401)
    name = body.name.strip()
    if not name or len(name) > services.MAX_NAME_LENGTH:
        return error_response(
            f"Please enter your name (up to {services.MAX_NAME_LENGTH} characters).", 400
        )
    updated = services.update_teacher_name(teacher["id"], name)
    return {"status": "success", "teacher": services.public_teacher(updated)}


@router.post("/delete-account/")
def delete_account(body: PasswordBody, request: Request):
    teacher = services.current_teacher(request)
    if teacher is None:
        return error_response("You are not logged in.", 401)
    if not services.verify_password(body.password, teacher["password_hash"]):
        return error_response("That password is incorrect.", 401, code="wrong_password")
    services.delete_teacher(teacher)
    response = JSONResponse(
        content={"status": "success", "message": "Your account has been deleted."}
    )
    clear_session_cookie(response)
    return response


@router.get("/me/")
def me(request: Request):
    teacher = services.current_teacher(request)
    if teacher is None:
        return error_response("You are not logged in.", 401)
    return {"status": "success", "teacher": services.public_teacher(teacher)}
