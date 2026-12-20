import hashlib
import hmac
import ipaddress
import json
import logging
import mimetypes
import re
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from .config import (
    ConfigError,
    ConfigWriteError,
    action_for,
    public_config,
    save_config,
    set_active_profile,
    settings_view,
    update_settings,
)
from .executor import ActionError, WindowsExecutor

ACTION_PATH = re.compile(r"/api/actions/([a-z0-9-]{1,64})")
STATIC_FILES = {
    "/": "index.html",
    "/index.html": "index.html",
    "/app.js": "app.js",
    "/styles.css": "styles.css",
    "/manifest.webmanifest": "manifest.webmanifest",
    "/icon.svg": "icon.svg",
    "/settings.html": "settings.html",
    "/settings.js": "settings.js",
    "/settings.css": "settings.css",
}


class StreamdeckServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address, config, web_root, executor=None, pairing_code=None, config_path=None):
        super().__init__(address, StreamdeckHandler)
        self.config = config
        self.config_path = Path(config_path) if config_path is not None else None
        self.web_root = Path(web_root).resolve()
        self.executor = executor or WindowsExecutor()
        self.pairing_code = pairing_code or f"{secrets.randbelow(1000000):06d}"
        self.sessions = {}
        self.pair_attempts = {}
        self.action_lock = threading.Lock()
        self.state_lock = threading.Lock()
        self.config_lock = threading.RLock()


class StreamdeckHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "Streamdeck"
    sys_version = ""

    def do_GET(self):
        if not self._valid_host():
            self._json_response(403, {"error": "Ongeldige host."})
            return
        path = urlsplit(self.path).path
        if path == "/api/health":
            self._json_response(200, {"status": "ok"})
            return
        if path == "/api/config":
            if not self._authorized():
                self._json_response(401, {"error": "Koppel eerst dit apparaat."})
                return
            with self.server.config_lock:
                response = public_config(self.server.config)
            self._json_response(200, response)
            return
        if path == "/api/settings":
            if not self._authorized():
                self._json_response(401, {"error": "Koppel eerst dit apparaat."})
                return
            with self.server.config_lock:
                response = settings_view(self.server.config)
            self._json_response(200, response)
            return
        if path == "/api/state":
            if not self._authorized():
                self._json_response(401, {"error": "Koppel eerst dit apparaat."})
                return
            try:
                state = self.server.executor.get_state()
            except Exception as error:
                logging.getLogger(__name__).info("Status niet beschikbaar: %s", error)
                state = {"volumeMuted": None}
            self._json_response(200, state)
            return
        if path in STATIC_FILES:
            self._static(STATIC_FILES[path])
            return
        self._json_response(404, {"error": "Niet gevonden."})

    def do_POST(self):
        if not self._valid_host() or not self._valid_origin():
            self._json_response(403, {"error": "Ongeldige herkomst."})
            return
        if self.headers.get("Transfer-Encoding"):
            self._json_response(400, {"error": "Transfer-Encoding wordt niet ondersteund."})
            return
        path = urlsplit(self.path).path
        if path == "/api/pair":
            self._pair()
            return
        if path == "/api/settings":
            self._settings_save()
            return
        if path == "/api/settings/active":
            self._settings_activate()
            return
        if path == "/api/logout":
            if not self._authorized():
                self._json_response(401, {"error": "Niet gekoppeld."})
                return
            if not self._empty_body():
                return
            self._revoke_token()
            self._json_response(200, {"ok": True})
            return
        match = ACTION_PATH.fullmatch(path)
        if match:
            self._action(match.group(1))
            return
        self._json_response(404, {"error": "Niet gevonden."})

    def log_message(self, format_string, *args):
        logging.getLogger(__name__).info("%s - %s", self.client_address[0], format_string % args)

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
            "connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
        )
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _settings_save(self):
        if not self._authorized():
            self._json_response(401, {"error": "Koppel eerst dit apparaat."})
            return
        data = self._json_body(maximum=65536)
        if data is None:
            return
        if set(data) != {"profile", "buttons"}:
            self._json_response(400, {"error": "Geef een profiel en een knoppenlijst op."})
            return
        self._write_settings(data["profile"], data["buttons"])

    def _settings_activate(self):
        if not self._authorized():
            self._json_response(401, {"error": "Koppel eerst dit apparaat."})
            return
        data = self._json_body()
        if data is None:
            return
        if set(data) != {"profile"}:
            self._json_response(400, {"error": "Geef een profiel op."})
            return
        self._write_settings(data["profile"], None)

    def _write_settings(self, profile_id, buttons):
        if self.server.config_path is None:
            self._json_response(503, {"error": "Opslaan is niet beschikbaar voor deze server."})
            return
        try:
            with self.server.config_lock:
                if buttons is None:
                    updated = set_active_profile(self.server.config, profile_id)
                else:
                    updated = update_settings(self.server.config, profile_id, buttons)
                save_config(self.server.config_path, updated)
                self.server.config = updated
                response = {
                    "ok": True,
                    "settings": settings_view(updated),
                    "config": public_config(updated),
                }
        except ConfigError as error:
            self._json_response(400, {"error": str(error)})
            return
        except ConfigWriteError as error:
            logging.getLogger(__name__).error("Configuratie opslaan mislukt: %s", error)
            self._json_response(500, {"error": "De configuratie kon niet worden opgeslagen."})
            return
        self._json_response(200, response)

    def _pair(self):
        if self._pair_blocked():
            self._json_response(429, {"error": "Te veel pogingen. Wacht vijf minuten."})
            return
        data = self._json_body()
        if data is None:
            return
        code = data.get("code")
        if not isinstance(code, str) or not hmac.compare_digest(code, self.server.pairing_code):
            self._record_pair_failure()
            self._json_response(401, {"error": "Onjuiste koppelcode."})
            return
        token = secrets.token_urlsafe(32)
        digest = self._token_digest(token)
        with self.server.state_lock:
            self.server.sessions[digest] = time.monotonic() + 43200
            self.server.pair_attempts.pop(self.client_address[0], None)
        self._json_response(200, {"token": token, "expiresIn": 43200})

    def _action(self, identifier):
        if not self._authorized():
            self._json_response(401, {"error": "Koppel eerst dit apparaat."})
            return
        if not self._empty_body():
            return
        with self.server.config_lock:
            action = action_for(self.server.config, identifier)
        if action is None:
            self._json_response(404, {"error": "Deze knop bestaat niet."})
            return
        try:
            with self.server.action_lock:
                self.server.executor.execute(action)
        except ActionError as error:
            logging.getLogger(__name__).warning("Actie mislukt: %s", error)
            self._json_response(500, {"error": "De actie kon niet worden uitgevoerd."})
            return
        except Exception:
            logging.getLogger(__name__).exception("Onverwachte fout tijdens een actie")
            self._json_response(500, {"error": "De actie kon niet worden uitgevoerd."})
            return
        self._json_response(200, {"ok": True, "id": identifier})

    def _authorized(self):
        header = self.headers.get("Authorization", "")
        if not header.startswith("Bearer "):
            return False
        token = header[7:]
        if not token or len(token) > 256:
            return False
        digest = self._token_digest(token)
        with self.server.state_lock:
            expiry = self.server.sessions.get(digest)
            if expiry is None:
                return False
            if expiry <= time.monotonic():
                self.server.sessions.pop(digest, None)
                return False
        return True

    def _revoke_token(self):
        token = self.headers.get("Authorization", "")[7:]
        with self.server.state_lock:
            self.server.sessions.pop(self._token_digest(token), None)

    def _pair_blocked(self):
        with self.server.state_lock:
            attempts = self.server.pair_attempts.get(self.client_address[0], [])
            recent = [moment for moment in attempts if time.monotonic() - moment < 300]
            self.server.pair_attempts[self.client_address[0]] = recent
            return len(recent) >= 5

    def _record_pair_failure(self):
        with self.server.state_lock:
            attempts = self.server.pair_attempts.get(self.client_address[0], [])
            attempts.append(time.monotonic())
            self.server.pair_attempts[self.client_address[0]] = attempts[-5:]

    def _json_body(self, maximum=4096):
        content_type = self.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
        if content_type != "application/json":
            self._json_response(415, {"error": "Gebruik application/json."})
            return None
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            self._json_response(411, {"error": "Content-Length ontbreekt."})
            return None
        if length < 0 or length > maximum:
            self._json_response(413, {"error": "Request is te groot."})
            return None
        try:
            data = json.loads(self.rfile.read(length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            self._json_response(400, {"error": "Ongeldige JSON."})
            return None
        if not isinstance(data, dict):
            self._json_response(400, {"error": "Een JSON-object is vereist."})
            return None
        return data

    def _empty_body(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = -1
        if length != 0:
            self._json_response(400, {"error": "Deze actie heeft geen request-body nodig."})
            return False
        return True

    def _valid_host(self):
        host = self.headers.get("Host", "")
        try:
            hostname = urlsplit(f"http://{host}").hostname
            if hostname and hostname.lower() == "localhost":
                return True
            ipaddress.ip_address(hostname)
            return True
        except ValueError:
            return False

    def _valid_origin(self):
        origin = self.headers.get("Origin")
        if origin is None:
            return True
        try:
            parsed = urlsplit(origin)
            return parsed.scheme == "http" and parsed.netloc.lower() == self.headers.get("Host", "").lower()
        except ValueError:
            return False

    def _static(self, filename):
        path = (self.server.web_root / filename).resolve()
        if self.server.web_root not in path.parents or not path.is_file():
            self._json_response(404, {"error": "Niet gevonden."})
            return
        content = path.read_bytes()
        content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if path.suffix in {".html", ".js", ".css", ".svg", ".webmanifest"}:
            content_type += "; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def _json_response(self, status, data):
        content = json.dumps(data, ensure_ascii=False).encode("utf-8")
        if status >= 400:
            self.close_connection = True
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        if status >= 400:
            self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(content)

    @staticmethod
    def _token_digest(token):
        return hashlib.sha256(token.encode("utf-8")).hexdigest()
