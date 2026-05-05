from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth_dependencies import get_current_user
from ..database import get_db
from ..models import UserAccount
from ..schemas import AuthUserResponse, LoginRequest, LoginResponse
from ..security import create_access_token, verify_password

router = APIRouter(tags=["auth"])


def _to_auth_user(user: UserAccount) -> AuthUserResponse:
    return AuthUserResponse(
        id=user.id,
        email=user.email,
        role=user.role,  # type: ignore[arg-type]
        name=user.full_name,
        team_name=user.team_name,
    )


@router.post("/auth/login", response_model=LoginResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(UserAccount).filter_by(email=payload.email.strip().lower()).first()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials."
        )
    if not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials."
        )

    token = create_access_token(subject=str(user.id), role=user.role)
    return LoginResponse(token=token, user=_to_auth_user(user))


@router.get("/auth/me", response_model=AuthUserResponse)
def me(user: UserAccount = Depends(get_current_user)):
    return _to_auth_user(user)
