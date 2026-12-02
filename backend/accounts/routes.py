import os

from fastapi import APIRouter, BackgroundTasks, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from accounts import services
from accounts.mailer import send_verification_email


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


def error_response(message, status_code, code=None):
    content = {"status": "error", "message": message}
    if code:
        content["code"] = code
    return JSONResponse(status_code=status_code, content=content)


def secure_cookies():
    return os.getenv("COOKIE_SECURE", "false").lower() == "true"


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
    if not (
        services.MIN_PASSWORD_LENGTH
        <= len(body.password)
        <= services.MAX_PASSWORD_LENGTH
    ):
        return error_response(
            f"Passwords must be {services.MIN_PASSWORD_LENGTH} to "
            f"{services.MAX_PASSWORD_LENGTH} characters long.",
            400,
        )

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
            "Log in to request a new one.",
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
    teacher = services.authenticate(body.email, body.password)
    if teacher is None:
        return error_response("Wrong email or password.", 401)
    if not teacher["is_verified"]:
        return error_response(
            "Please verify your email before logging in. "
            "Check your inbox for the link we sent.",
            403,
            code="email_not_verified",
        )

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
    response.delete_cookie(
        services.SESSION_COOKIE,
        httponly=True,
        samesite="lax",
        secure=secure_cookies(),
        path="/",
    )
    return response


@router.get("/me/")
def me(request: Request):
    teacher = services.current_teacher(request)
    if teacher is None:
        return error_response("You are not logged in.", 401)
    return {"status": "success", "teacher": services.public_teacher(teacher)}
