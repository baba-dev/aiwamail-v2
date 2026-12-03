"""Optional synthetic-only loopback password bridge; no generic management proxy.
Deploy only after operator review on existing MIAB host, behind TLS reverse proxy.
"""
import base64
import hmac
import imaplib
import json
import os
import re
import ssl
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

def valid_password(value, minimum=1, maximum=128):
    return isinstance(value, str) and minimum <= len(value) <= maximum and all(32 <= ord(c) <= 126 for c in value)

def config():
    host = os.environ["MIAB_IMAP_HOST"]
    email = os.environ["MIAB_SYNTHETIC_EMAIL"].lower()
    token = os.environ["AIWAMAIL_ADAPTER_TOKEN"]
    if not re.fullmatch(r"[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}", host) or not re.fullmatch(r"[a-z0-9][a-z0-9._+-]*@[a-z0-9.-]+\.[a-z]{2,}", email) or not re.fullmatch(r"[a-f0-9]{64}", token):
        raise ValueError("Invalid adapter configuration")
    # Privileged MIAB key stays on the server, never sent to AiwaMail Worker.
    admin_key = Path(os.environ.get("MIAB_LOCAL_API_KEY_FILE", "/var/lib/mailinabox/api.key")).read_text().strip()
    if not admin_key or len(admin_key) > 512:
        raise ValueError("Invalid local key")
    return host, email, token, admin_key

def verify(host, email, password):
    conn = None
    try:
        conn = imaplib.IMAP4_SSL(host, 993, ssl_context=ssl.create_default_context(), timeout=6)
        status, _ = conn.login(email, password)
        return status == "OK"
    except (imaplib.IMAP4.error, OSError):
        return False
    finally:
        if conn:
            try:
                conn.shutdown()
            except OSError:
                pass

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def change(host, allowed, key, payload):
    if not isinstance(payload, dict) or set(payload) != {"email", "currentPassword", "newPassword"}:
        return 422
    email, old, new = payload["email"], payload["currentPassword"], payload["newPassword"]
    if email != allowed or not valid_password(old, maximum=512) or not valid_password(new, 12) or old == new:
        return 422
    if not verify(host, email, old):
        return 422
    # Once dispatched any failure is uncertain; never retry automatically.
    body = urllib.parse.urlencode({"email": email, "password": new}).encode()
    auth = base64.b64encode((key + ":").encode()).decode("ascii")
    req = urllib.request.Request("http://127.0.0.1:10222/mail/users/password", data=body, headers={"Authorization": "Basic " + auth, "Content-Type": "application/x-www-form-urlencoded"}, method="POST")
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
        with opener.open(req, timeout=8) as response:
            if response.status != 200 or response.read(1025).strip() != b"OK":
                return 503
        return 204 if verify(host, email, new) else 503
    except (OSError, urllib.error.URLError):
        return 503

def main():
    host, allowed, token, key = config()
    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(5)
        def log_message(self, *args):
            pass
        def reply(self, status):
            self.send_response(status)
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-AiwaMail-Adapter", "password-v1")
            self.send_header("Content-Length", "0")
            self.end_headers()
        def do_POST(self):
            if self.path != "/v1/password/change" or not hmac.compare_digest(self.headers.get("Authorization", "").encode(), ("Bearer " + token).encode()):
                return self.reply(404)
            if self.headers.get("Content-Type") != "application/json" or self.headers.get("Transfer-Encoding"):
                return self.reply(422)
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 4096:
                    return self.reply(422)
                data = self.rfile.read(size)
                if len(data) != size:
                    return self.reply(422)
                payload = json.loads(data)
            except (ValueError, OSError):
                return self.reply(422)
            try:
                self.reply(change(host, allowed, key, payload))
            except Exception:
                self.reply(503)
        def do_GET(self):
            self.reply(404)
    # Single-threaded deliberately serializes the only allowlisted test mailbox.
    HTTPServer(("127.0.0.1", 8791), Handler).serve_forever()

if __name__ == "__main__":
    main()
