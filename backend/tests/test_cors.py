from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.database import SessionLocal, get_db
from app.main import configure_cors
from app.routers.auth import router as auth_router
from app.core.config import settings


PRODUCTION_ORIGIN = "https://perform-ai-beryl.vercel.app"


def _production_cors_app():
    app = FastAPI()
    app.include_router(auth_router)

    def override_get_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    origins = configure_cors(app, f"{PRODUCTION_ORIGIN}/", "production")
    assert origins == [PRODUCTION_ORIGIN]
    assert "*" not in origins
    return app


def test_production_origin_can_read_demo_accounts_and_post_login(client):
    with TestClient(_production_cors_app()) as cors_client:
        account_response = cors_client.get("/auth/demo-accounts", headers={"Origin": PRODUCTION_ORIGIN})
        assert account_response.status_code == 200
        assert account_response.headers["access-control-allow-origin"] == PRODUCTION_ORIGIN
        assert account_response.headers["access-control-allow-credentials"] == "true"

        login_response = cors_client.post(
            "/auth/login",
            headers={"Origin": PRODUCTION_ORIGIN},
            json={"identifier": "4JK26AI001", "password": settings.DEMO_DEFAULT_STUDENT_PASS},
        )
        assert login_response.status_code == 200
        assert login_response.headers["access-control-allow-origin"] == PRODUCTION_ORIGIN
        assert login_response.headers["access-control-allow-credentials"] == "true"


def test_production_origin_allows_login_preflight(client):
    with TestClient(_production_cors_app()) as cors_client:
        response = cors_client.options(
            "/auth/login",
            headers={
                "Origin": PRODUCTION_ORIGIN,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type,authorization",
            },
        )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == PRODUCTION_ORIGIN
    assert response.headers["access-control-allow-credentials"] == "true"
    assert "POST" in response.headers["access-control-allow-methods"]
    assert "content-type" in response.headers["access-control-allow-headers"].lower()
    assert "authorization" in response.headers["access-control-allow-headers"].lower()


def test_development_cors_keeps_both_localhost_origins():
    app = FastAPI()
    origins = configure_cors(app, "http://localhost:3000", "development")
    assert origins == [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]


def test_frontend_url_must_be_an_origin():
    for invalid_url in (
        "",
        "https://perform-ai-beryl.vercel.app/login",
        "https://perform-ai-beryl.vercel.app?next=/login",
    ):
        try:
            configure_cors(FastAPI(), invalid_url, "production")
        except ValueError as exc:
            assert "FRONTEND_URL" in str(exc)
        else:
            raise AssertionError(f"Expected FRONTEND_URL validation for {invalid_url!r}")
