"""Unified client for Tonghuashun Hithink Financial-API (Fuyao REST API).

Design principles:
- Reads API key strictly from parameter or ``HITHINK_FINANCE_API_KEY`` env var.
- Never logs, prints, or includes the API key in error messages.
- Enforces gentle pacing between requests (default 0.22s) to stay well within limits.
- Retries transient HTTP 5xx, transport errors, and HTTP 429 ``rate_limited``.
- Immediately trips a circuit breaker on ``daily_limited`` (no wasted retries).
- Preserves ``None`` values in upstream JSON payloads (never coerces to ``0``).
"""

from __future__ import annotations

import os
import time
from typing import Any, Callable, Mapping, Sequence
from urllib.parse import urlparse

import httpx

DEFAULT_BASE_URL = "https://fuyao.aicubes.cn"
DEFAULT_MIN_INTERVAL_SEC = 0.22
DEFAULT_TIMEOUT_SEC = 18.0
DEFAULT_MAX_RETRIES = 2


class FuyaoError(RuntimeError):
    """Base exception for Fuyao API errors."""


class FuyaoMissingKeyError(FuyaoError):
    """Raised when HITHINK_FINANCE_API_KEY is missing or blank."""


class FuyaoDailyLimitError(FuyaoError):
    """Raised when upstream quota returns daily_limited."""


class FuyaoApiError(FuyaoError):
    """Raised on non-retryable or exhausted API / transport failures."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        code: int | None = None,
        request_id: str | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.request_id = request_id


def sanitize_message(text: str, secret: str | None = None) -> str:
    """Strip any accidental secret occurrence from diagnostic strings."""
    cleaned = (text or "").strip()
    if secret and secret in cleaned:
        cleaned = cleaned.replace(secret, "[REDACTED]")
    return cleaned


def _is_daily_limited(status_code: int, code: Any, message: str) -> bool:
    msg = (message or "").lower()
    if "daily_limited" in msg:
        return True
    return status_code == 429 and str(code) == "4001" and "daily" in msg


def _is_rate_limited(status_code: int, code: Any, message: str) -> bool:
    msg = (message or "").lower()
    if "rate_limited" in msg:
        return True
    return status_code == 429 and not _is_daily_limited(status_code, code, message)


def to_float_or_none(value: Any) -> float | None:
    """Convert numeric values to float while preserving None/empty/NaN as None."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        f = float(value)
        return f if f == f else None
    text = str(value).strip().replace(",", "")
    if not text or text in {"-", "--", "N/A", "null", "None"}:
        return None
    if text.endswith("%"):
        text = text[:-1].strip()
    try:
        f = float(text)
        return f if f == f else None
    except ValueError:
        return None


def to_int_or_none(value: Any) -> int | None:
    """Convert numeric values to int while preserving None/invalid as None."""
    f = to_float_or_none(value)
    if f is None:
        return None
    return int(round(f))


def _normalize_batch_thscodes(thscodes: Sequence[str]) -> str:
    """Validate and serialize 1..10 Fuyao thscodes for batch endpoints."""
    if isinstance(thscodes, (str, bytes)):
        raise ValueError("thscodes must be a sequence of codes, not a raw string")
    raw = [str(code).strip().upper() for code in thscodes]
    if not raw:
        raise ValueError("thscodes must contain at least 1 code")
    # Fuyao counts max 10 items BEFORE deduplication.
    if len(raw) > 10:
        raise ValueError(f"Fuyao batch endpoints accept at most 10 thscodes, got {len(raw)}")
    if any(not code for code in raw):
        raise ValueError("thscodes must not contain empty entries")
    return ",".join(raw)


def _validate_financials_batch_params(period: str, limit: int) -> dict[str, Any]:
    if period not in {"annual", "quarterly"}:
        raise ValueError(f"period must be 'annual' or 'quarterly', got {period!r}")
    if isinstance(limit, bool) or not isinstance(limit, int) or not (1 <= limit <= 20):
        raise ValueError(f"limit must be an integer in [1, 20], got {limit!r}")
    return {"period": period, "limit": limit}


class FuyaoClient:
    """Paced, circuit-breaking HTTP client for Fuyao REST API."""

    def __init__(
        self,
        api_key: str | None = None,
        *,
        base_url: str = DEFAULT_BASE_URL,
        min_interval_sec: float = DEFAULT_MIN_INTERVAL_SEC,
        timeout_sec: float = DEFAULT_TIMEOUT_SEC,
        max_retries: int = DEFAULT_MAX_RETRIES,
        client: httpx.Client | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
        clock_fn: Callable[[], float] = time.monotonic,
    ) -> None:
        key = (api_key if api_key is not None else os.environ.get("HITHINK_FINANCE_API_KEY", "")).strip()
        if not key:
            raise FuyaoMissingKeyError("HITHINK_FINANCE_API_KEY is not configured")
        self._api_key = key
        self.base_url = base_url.rstrip("/")
        self.min_interval_sec = max(0.0, float(min_interval_sec))
        self.timeout_sec = float(timeout_sec)
        self.max_retries = max(0, int(max_retries))
        self._sleep = sleep_fn
        self._clock = clock_fn
        self._last_request_at: float | None = None
        self._owns_client = client is None
        self._client = client or httpx.Client(
            base_url=self.base_url,
            timeout=self.timeout_sec,
            headers={
                "X-api-key": self._api_key,
                "Accept": "application/json",
                "User-Agent": "wealth-compass-public/1.0 (+https://github.com/wangqiuquan/wealth-compass-public)",
            },
        )
        self.daily_limited = False
        self.request_count = 0

    def __repr__(self) -> str:
        return (
            f"FuyaoClient(base_url={self.base_url!r}, "
            f"request_count={self.request_count}, daily_limited={self.daily_limited})"
        )

    def __enter__(self) -> "FuyaoClient":
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def _pace(self) -> None:
        if self._last_request_at is not None and self.min_interval_sec > 0:
            elapsed = self._clock() - self._last_request_at
            wait = self.min_interval_sec - elapsed
            if wait > 0:
                self._sleep(wait)
        self._last_request_at = self._clock()

    def get_json(self, path: str, params: Mapping[str, Any] | None = None) -> Any:
        """Issue GET request and return the envelope ``data`` payload."""
        if self.daily_limited:
            raise FuyaoDailyLimitError("Fuyao circuit breaker open: daily_limited already hit")

        if not isinstance(path, str) or not path.startswith("/") or path.startswith("//") or "\\" in path:
            raise FuyaoApiError(
                f"Fuyao path must be a relative path starting with '/': {sanitize_message(str(path), self._api_key)}"
            )
        parsed_base = urlparse(self.base_url)
        url = f"{self.base_url}{path}"
        parsed_url = urlparse(url)
        if parsed_url.scheme != parsed_base.scheme or parsed_url.netloc != parsed_base.netloc:
            raise FuyaoApiError(f"Fuyao refused unexpected host for path: {sanitize_message(path, self._api_key)}")
        clean_params = (
            {k: v for k, v in params.items() if v is not None}
            if params
            else None
        )
        headers = {"X-api-key": self._api_key, "Accept": "application/json"}

        attempt = 0
        while True:
            self._pace()
            self.request_count += 1
            try:
                resp = self._client.get(url, params=clean_params, headers=headers)
            except httpx.HTTPError as exc:
                if attempt < self.max_retries:
                    attempt += 1
                    self._sleep(0.5 * (2 ** (attempt - 1)))
                    continue
                raise FuyaoApiError(
                    f"Fuyao transport error on {path}: {sanitize_message(str(exc), self._api_key)}"
                ) from exc

            status = resp.status_code
            payload: Any = None
            try:
                payload = resp.json()
            except ValueError:
                payload = None

            code = payload.get("code") if isinstance(payload, dict) else None
            message = sanitize_message(
                str(payload.get("message") if isinstance(payload, dict) and payload.get("message") is not None else resp.text[:200]),
                self._api_key,
            )
            request_id = str(payload.get("request_id")) if isinstance(payload, dict) and payload.get("request_id") else None

            if _is_daily_limited(status, code, message):
                self.daily_limited = True
                raise FuyaoDailyLimitError(f"Fuyao daily quota exhausted ({path}): {message or 'daily_limited'}")

            if _is_rate_limited(status, code, message) or status >= 500:
                if attempt < self.max_retries:
                    attempt += 1
                    self._sleep(0.6 * (2 ** (attempt - 1)))
                    continue
                raise FuyaoApiError(
                    f"Fuyao retry exhausted ({status}) on {path}: {message}",
                    status_code=status,
                    code=to_int_or_none(code),
                    request_id=request_id,
                )

            if status != 200:
                raise FuyaoApiError(
                    f"Fuyao HTTP {status} on {path}: {message}",
                    status_code=status,
                    code=to_int_or_none(code),
                    request_id=request_id,
                )

            if not isinstance(payload, dict):
                raise FuyaoApiError(f"Fuyao invalid JSON envelope on {path}", status_code=status)

            if payload.get("code") != 0:
                raise FuyaoApiError(
                    f"Fuyao code={payload.get('code')} on {path}: {message}",
                    status_code=status,
                    code=to_int_or_none(payload.get("code")),
                    request_id=request_id,
                )

            return payload.get("data")

    # ---- High-level convenience wrappers for A2 & A3 ----

    def limit_up_statistics(self) -> Any:
        return self.get_json("/api/a-share/special-data/limit-up-statistics")

    def limit_up_pool(
        self,
        *,
        page: int = 1,
        size: int = 30,
        sort_field: str = "continue_day_cnt",
        sort_dir: str = "desc",
    ) -> Any:
        return self.get_json(
            "/api/a-share/special-data/limit-up-pool",
            {"page": page, "size": size, "sort_field": sort_field, "sort_dir": sort_dir},
        )

    def limit_down_pool(self, *, page: int = 1, size: int = 20) -> Any:
        return self.get_json(
            "/api/a-share/special-data/limit-down-pool",
            {"page": page, "size": size},
        )

    def dragon_tiger_list(self, *, board_type: str = "org") -> Any:
        return self.get_json(
            "/api/a-share/special-data/dragon-tiger-list",
            {"board_type": board_type},
        )

    def hot_stock_list(self, *, period: str = "day") -> Any:
        return self.get_json(
            "/api/a-share/special-data/hot-stock-list",
            {"period": period},
        )

    def anomaly_analysis_list(self) -> Any:
        return self.get_json("/api/a-share/special-data/anomaly-analysis-list")

    def topic_hot_list(self, *, limit: int = 8, important_only: bool = False) -> Any:
        return self.get_json(
            "/api/news/topic/hot-list",
            {"limit": limit, "important_only": str(important_only).lower()},
        )

    def fund_portfolio_holdings(self, thscode: str) -> Any:
        return self.get_json("/api/fund/portfolio/holdings", {"thscode": thscode})

    def fund_holders_detail(self, thscode: str) -> Any:
        return self.get_json("/api/fund/holders/detail", {"thscode": thscode})

    # ---- A-share batch financial statements (max 10 thscodes/call) ----

    def income_statements_batch(
        self,
        thscodes: Sequence[str],
        *,
        period: str = "quarterly",
        limit: int = 4,
    ) -> Any:
        params = _validate_financials_batch_params(period, limit)
        params["thscodes"] = _normalize_batch_thscodes(thscodes)
        return self.get_json("/api/a-share/financials/income-statements-batch", params)

    def balance_sheets_batch(
        self,
        thscodes: Sequence[str],
        *,
        period: str = "quarterly",
        limit: int = 4,
    ) -> Any:
        params = _validate_financials_batch_params(period, limit)
        params["thscodes"] = _normalize_batch_thscodes(thscodes)
        return self.get_json("/api/a-share/financials/balance-sheets-batch", params)

    def cash_flow_statements_batch(
        self,
        thscodes: Sequence[str],
        *,
        period: str = "quarterly",
        limit: int = 4,
    ) -> Any:
        params = _validate_financials_batch_params(period, limit)
        params["thscodes"] = _normalize_batch_thscodes(thscodes)
        return self.get_json("/api/a-share/financials/cash-flow-statements-batch", params)
