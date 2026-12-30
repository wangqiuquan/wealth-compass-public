"""Unit tests for scripts/scan.py multi-source HK Connect fallback and retries."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx

SCRIPT_DIR = Path(__file__).resolve().parent.parent / "scripts"
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import scan  # noqa: E402


class TestScanHardening(unittest.TestCase):
    def test_get_retry_succeeds_after_transient_connect_error(self) -> None:
        calls = {"n": 0}

        def handler(request: httpx.Request) -> httpx.Response:
            calls["n"] += 1
            if calls["n"] == 1:
                raise httpx.ConnectError("[Errno 104] Connection reset by peer", request=request)
            if calls["n"] == 2:
                raise httpx.RemoteProtocolError("Server disconnected", request=request)
            return httpx.Response(200, json={"ok": True})

        with httpx.Client(transport=httpx.MockTransport(handler)) as client, \
                mock.patch.object(scan.time, "sleep"):
            resp = scan._get_retry(client, "https://example.com/test", attempts=3)
        self.assertEqual(resp.json(), {"ok": True})
        self.assertEqual(calls["n"], 3)

    def test_fetch_hk_connect_ids_falls_back_to_cache_when_live_sources_fail(self) -> None:
        cached_codes = [f"{i:05d}.HK" for i in range(1, 321)]
        with tempfile.TemporaryDirectory() as td:
            cache_path = Path(td) / "hk-connect-ids.json"
            cache_path.write_text(
                json.dumps({"updated_at": "2026-12-29", "source": "szse", "count": len(cached_codes), "ids": cached_codes}),
                encoding="utf8",
            )

            def failing_handler(request: httpx.Request) -> httpx.Response:
                if "szse.cn" in str(request.url):
                    raise httpx.ConnectError("[Errno 104] Connection reset by peer", request=request)
                raise httpx.RemoteProtocolError("Server disconnected", request=request)

            with httpx.Client(transport=httpx.MockTransport(failing_handler)) as client, \
                    mock.patch.object(scan, "HK_CONNECT_CACHE", cache_path), \
                    mock.patch.object(scan.time, "sleep"):
                ids, source = scan.fetch_hk_connect_ids(client, "2026-12-30")

        self.assertEqual(len(ids), 320)
        self.assertEqual(source, "cache:2026-12-29")

    def test_fetch_hk_connect_ids_updates_cache_from_live_eastmoney(self) -> None:
        em_rows = [{"f12": f"{i:05d}"} for i in range(1, 341)]

        def handler(request: httpx.Request) -> httpx.Response:
            if "push2delay.eastmoney.com" in str(request.url):
                pn = int(request.url.params["pn"])
                chunk = em_rows[(pn - 1) * 100 : pn * 100]
                return httpx.Response(200, json={"data": {"total": len(em_rows), "diff": chunk}})
            raise httpx.ConnectError("should not hit fallback", request=request)

        with tempfile.TemporaryDirectory() as td:
            cache_path = Path(td) / "hk-connect-ids.json"
            with httpx.Client(transport=httpx.MockTransport(handler)) as client, \
                    mock.patch.object(scan, "HK_CONNECT_CACHE", cache_path), \
                    mock.patch.object(scan.time, "sleep"):
                ids, source = scan.fetch_hk_connect_ids(client, "2026-12-30")

            self.assertEqual(len(ids), 340)
            self.assertEqual(source, "eastmoney:push2delay.eastmoney.com")
            self.assertTrue(cache_path.exists())
            saved = json.loads(cache_path.read_text(encoding="utf8"))
            self.assertEqual(saved["updated_at"], "2026-12-30")
            self.assertEqual(saved["count"], 340)
            self.assertIn("00001.HK", saved["ids"])
            self.assertIn("00340.HK", saved["ids"])


if __name__ == "__main__":
    unittest.main()
