import hashlib
import http.client
import json
import logging
import threading
import unittest
from pathlib import Path

from pc_helper.config import load_config
from pc_helper.executor import ActionError
from pc_helper.server import StreamdeckServer

ROOT = Path(__file__).resolve().parents[1]


class FakeExecutor:
    def __init__(self):
        self.actions = []
        self.volume_muted = False
        self.state_error = None

    def execute(self, action):
        self.actions.append(action)

    def get_state(self):
        if self.state_error:
            raise self.state_error
        return {"volumeMuted": self.volume_muted}


class ServerTests(unittest.TestCase):
    def setUp(self):
        logging.disable(logging.CRITICAL)
        self.config = load_config(ROOT / "config.example.json")
        self.executor = FakeExecutor()
        self.server = StreamdeckServer(
            ("127.0.0.1", 0),
            self.config,
            ROOT / "web",
            executor=self.executor,
            pairing_code="123456",
        )
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        logging.disable(logging.NOTSET)

    def request(self, method, path, body=None, headers=None):
        headers = dict(headers or {})
        if isinstance(body, (dict, list)):
            body = json.dumps(body)
            headers.setdefault("Content-Type", "application/json")
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        connection.request(method, path, body=body, headers=headers)
        response = connection.getresponse()
        content = response.read()
        response_headers = dict(response.getheaders())
        status = response.status
        connection.close()
        if response_headers.get("Content-Type", "").startswith("application/json"):
            data = json.loads(content)
        else:
            data = content.decode("utf-8")
        return status, response_headers, data

    def pair(self, code="123456"):
        status, _, data = self.request("POST", "/api/pair", {"code": code})
        self.assertEqual(status, 200)
        return data["token"]

    def auth(self, token):
        return {"Authorization": f"Bearer {token}"}

    def test_static_page_and_health_have_security_headers(self):
        status, headers, body = self.request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn('id="pair-view"', body)
        self.assertIn("default-src 'self'", headers["Content-Security-Policy"])
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        status, _, data = self.request("GET", "/api/health")
        self.assertEqual((status, data), (200, {"status": "ok"}))

    def test_config_and_actions_require_pairing(self):
        status, _, _ = self.request("GET", "/api/config")
        self.assertEqual(status, 401)
        status, _, _ = self.request("POST", "/api/actions/volume-up")
        self.assertEqual(status, 401)
        self.assertEqual(self.executor.actions, [])

    def test_pairing_returns_token_and_public_config(self):
        status, _, _ = self.request("POST", "/api/pair", {"code": "000000"})
        self.assertEqual(status, 401)
        token = self.pair()
        self.assertGreaterEqual(len(token), 32)
        status, _, data = self.request("GET", "/api/config", headers=self.auth(token))
        self.assertEqual(status, 200)
        self.assertEqual(len(data["buttons"]), 6)
        self.assertNotIn("action", data["buttons"][0])
        status, _, _ = self.request("GET", "/api/config", headers=self.auth("wrong"))
        self.assertEqual(status, 401)

    def test_state_requires_pairing_and_returns_volume_status(self):
        status, _, _ = self.request("GET", "/api/state")
        self.assertEqual(status, 401)
        token = self.pair()
        self.executor.volume_muted = True
        status, _, data = self.request("GET", "/api/state", headers=self.auth(token))
        self.assertEqual(status, 200)
        self.assertEqual(data, {"volumeMuted": True})

    def test_state_is_unknown_when_windows_audio_is_unavailable(self):
        token = self.pair()
        self.executor.state_error = ActionError("geen audio")
        status, _, data = self.request("GET", "/api/state", headers=self.auth(token))
        self.assertEqual(status, 200)
        self.assertEqual(data, {"volumeMuted": None})

    def test_only_configured_action_can_execute(self):
        token = self.pair()
        status, _, data = self.request("POST", "/api/actions/volume-up", headers=self.auth(token))
        self.assertEqual(status, 200)
        self.assertEqual(data, {"ok": True, "id": "volume-up"})
        self.assertEqual(self.executor.actions, [self.config["buttons"][3]["action"]])
        status, _, _ = self.request("POST", "/api/actions/not-configured", headers=self.auth(token))
        self.assertEqual(status, 404)
        status, _, _ = self.request(
            "POST",
            "/api/actions/volume-down",
            {"action": {"type": "app", "path": "C:\\Windows\\system32\\calc.exe"}},
            self.auth(token),
        )
        self.assertEqual(status, 400)
        self.assertEqual(len(self.executor.actions), 1)

    def test_logout_revokes_session(self):
        token = self.pair()
        status, _, _ = self.request("POST", "/api/logout", headers=self.auth(token))
        self.assertEqual(status, 200)
        status, _, _ = self.request("GET", "/api/config", headers=self.auth(token))
        self.assertEqual(status, 401)

    def test_expired_session_is_rejected(self):
        token = self.pair()
        digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
        self.server.sessions[digest] = 0
        status, _, _ = self.request("GET", "/api/config", headers=self.auth(token))
        self.assertEqual(status, 401)
        self.assertNotIn(digest, self.server.sessions)

    def test_pairing_rate_limit(self):
        for _ in range(5):
            status, _, _ = self.request("POST", "/api/pair", {"code": "000000"})
            self.assertEqual(status, 401)
        status, _, _ = self.request("POST", "/api/pair", {"code": "000000"})
        self.assertEqual(status, 429)
        status, _, _ = self.request("POST", "/api/pair", {"code": "123456"})
        self.assertEqual(status, 429)

    def test_invalid_host_and_origin_are_rejected(self):
        status, _, _ = self.request("GET", "/", headers={"Host": "evil.example"})
        self.assertEqual(status, 403)
        status, _, _ = self.request(
            "POST",
            "/api/pair",
            {"code": "123456"},
            {"Origin": "http://evil.example"},
        )
        self.assertEqual(status, 403)

    def test_unknown_static_path_is_not_served(self):
        status, _, _ = self.request("GET", "/../config.example.json")
        self.assertEqual(status, 404)
        status, _, _ = self.request("GET", "/config.example.json")
        self.assertEqual(status, 404)


if __name__ == "__main__":
    unittest.main()
