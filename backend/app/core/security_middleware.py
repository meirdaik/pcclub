"""HTTP security middleware: headers, rate limiting, and admin token enforcement."""

import hmac
import math
import time
from collections import defaultdict, deque
from collections.abc import Awaitable, Callable

from fastapi import Request, Response
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.types import ASGIApp

from app.core.config import Settings

_DOCS_PREFIXES = ("/docs", "/redoc", "/openapi.json")
_RATE_LIMITED_PATTERNS = (
    "/unlock",
    "/qr-unlock",
    "/redeem-promo",
    "/kaspi-topup/init",
    "/verify-pin",
    "/auth/otp",
    "/admin/auth/login",
)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Attach defensive browser and MIME-sniffing headers to every HTTP response."""

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy", "geolocation=(), microphone=(), camera=()"
        )
        response.headers.setdefault("X-XSS-Protection", "1; mode=block")
        if not request.url.path.startswith(_DOCS_PREFIXES):
            response.headers.setdefault("X-Frame-Options", "DENY")
        return response


class SlidingWindowRateLimitMiddleware(BaseHTTPMiddleware):
    """In-memory per-IP sliding window rate limiter for sensitive auth and unlock routes."""

    def __init__(
        self,
        app: ASGIApp,
        settings: Settings,
        *,
        limit: int = 40,
        window_seconds: int = 60,
        enforce_in_test: bool = False,
    ) -> None:
        super().__init__(app)
        self._settings = settings
        self._limit = limit
        self._window_seconds = window_seconds
        self._enforce_in_test = enforce_in_test
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def reset(self) -> None:
        """Clear recorded request timestamps (useful in unit tests)."""
        self._hits.clear()

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        if request.method == "OPTIONS":
            return await call_next(request)
        if self._settings.environment == "test" and not self._enforce_in_test:
            return await call_next(request)

        path = request.url.path
        if not any(pattern in path for pattern in _RATE_LIMITED_PATTERNS):
            return await call_next(request)

        client_ip = request.client.host if request.client else "unknown"
        now = time.monotonic()
        cutoff = now - self._window_seconds
        bucket = self._hits[client_ip]
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

        if len(bucket) >= self._limit:
            retry_after = max(1, math.ceil(self._window_seconds - (now - bucket[0])))
            return JSONResponse(
                status_code=429,
                content={
                    "detail": f"Rate limit exceeded. Try again in {retry_after}s.",
                    "error": {
                        "code": "rate_limit_exceeded",
                        "message": f"Too many requests. Retry after {retry_after}s.",
                    },
                },
                headers={"Retry-After": str(retry_after)},
            )

        bucket.append(now)
        return await call_next(request)


class AdminTokenMiddleware(BaseHTTPMiddleware):
    """Enforce X-Admin-Token header on admin routes whenever admin_api_key is configured."""

    def __init__(self, app: ASGIApp, settings: Settings) -> None:
        super().__init__(app)
        self._settings = settings

    @staticmethod
    def _is_exempt(method: str, path: str) -> bool:
        if method == "OPTIONS":
            return True
        if path in ("/v1/admin/auth/login", "/api/admin/verify-pin", "/v1/admin/verify-pin"):
            return True
        return method == "GET" and path in ("/api/admin/tariffs", "/v1/admin/tariffs")

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        expected = self._settings.admin_api_key
        if not expected:
            return await call_next(request)

        path = request.url.path
        is_admin_route = path.startswith("/api/admin/") or path.startswith("/v1/admin/")
        if not is_admin_route or self._is_exempt(request.method, path):
            return await call_next(request)

        provided = request.headers.get("X-Admin-Token", "")
        if not provided or not hmac.compare_digest(provided, expected):
            return JSONResponse(
                status_code=401,
                content={
                    "detail": "Missing or invalid X-Admin-Token header.",
                    "error": {
                        "code": "unauthorized_admin",
                        "message": "Admin authentication token required.",
                    },
                },
            )

        return await call_next(request)
