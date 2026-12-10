#!/usr/bin/env python3
"""CST-DEV Issue1947: fixed-route, READ-ONLY GitHub evidence socket.

A root-only host service uses the EXISTING GitHub CLI credential solely for
fixed GET operations for approved Core PR #1972. The app's UID 1000 never sees
the token, arbitrary paths, repository writes, or a remote listening port.

This is a transport only: the unchanged JS source verifier still validates
SHA, ruleset bypass actors, human approval, bot provenance, checks, all
reviewed files and advisory packet. No release/OTP/worker effects.
"""
import http.server
import json
import os
import re
import socket
import socketserver
import stat
import struct
import subprocess
import sys
import threading
import time
from pathlib import Path

SOCKET_DIR = Path("/var/lib/cst-issue1947-gh-readonly")
SOCKET_FILE = SOCKET_DIR / "read.sock"
REPO_API = "repos/Travelintrips/Core-AI-Foundation"
CORE_SHA = "d1c294bc29984f4fdfb99ea45240514e5bd785e6"
RULESET_ID = 28858616
MAX_BODY_BYTES = 245_000
MAX_CALLS_PER_MINUTE = 60

PATHS = frozenset((
    "/v1/pulls/1972",
    "/v1/rulesets/28858616",
    "/v1/pulls/1972/reviews?per_page=100",
    "/v1/commits/" + CORE_SHA + "/check-runs?per_page=100",
))
FILE_PAGE_RE = re.compile(r"^/v1/pulls/1972/files\?per_page=10&page=([1-9]|10)$")


def allowed(path):
    return path in PATHS or FILE_PAGE_RE.fullmatch(path) is not None


def normalize_response(output):
    if not isinstance(output, str) or "\n\n" not in output:
        raise ValueError("INVALID_GITHUB_HTTP_ENVELOPE")
    header, body = output.split("\n\n", 1)
    lines = header.splitlines()
    if not lines or not re.fullmatch(r"HTTP/(?:1\.1|2(?:\.0)?) 200(?: OK)?", lines[0]):
        raise ValueError("GITHUB_HTTP_STATUS_NOT_200")
    fields = {}
    for line in lines[1:]:
        if ":" not in line:
            raise ValueError("GITHUB_HTTP_HEADER_MALFORMED")
        key, value = line.split(":", 1)
        fields[key.strip().lower()] = value.strip()
    if not fields.get("content-type", "").lower().startswith("application/json"):
        raise ValueError("GITHUB_NOT_JSON")
    raw = body.encode("utf-8")
    if not 2 <= len(raw) <= MAX_BODY_BYTES:
        raise ValueError("GITHUB_RESPONSE_OUT_OF_BOUNDS")
    decoded = json.loads(body)
    if not isinstance(decoded, (dict, list)):
        raise ValueError("GITHUB_RESPONSE_WRONG_TYPE")
    return decoded, raw, fields.get("link")


def parse_github_response(path, output):
    data, body, link = normalize_response(output)
    if path == "/v1/rulesets/28858616":
        if not isinstance(data, dict) or data.get("id") != RULESET_ID or data.get("bypass_actors") != []:
            raise ValueError("GITHUB_RULESET_BYPASS_NOT_VERIFIED")
    return body, link


def fixed_read(path, runner=subprocess.run):
    if not allowed(path):
        raise ValueError("GH_PATH_NOT_ALLOWLISTED")
    suffix = path[len("/v1/"):]
    args = ["gh", "api", "-i", REPO_API + "/" + suffix]
    # No shell, no user-controlled GitHub host/repo/method, no token in argv.
    result = runner(args, capture_output=True, text=True, timeout=12)
    if result.returncode != 0:
        raise ValueError("GH_READ_FAILED")
    return parse_github_response(path, result.stdout)


# Windows unit QA imports this module but never starts a listener;
# on the Linux VPS the parent is strictly UnixStreamServer.
UNIX_ONLY_BASE = getattr(socketserver, "UnixStreamServer", socketserver.TCPServer)
class Server(socketserver.ThreadingMixIn, UNIX_ONLY_BASE):
    allow_reuse_address = False
    daemon_threads = True
    request_queue_size = 6


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    _gate_lock = threading.Lock()
    _calls = []

    def log_message(self, *args):
        # Never log user-supplied headers, account details or gh diagnostics.
        pass

    def error(self, status):
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        if not allowed(self.path):
            return self.error(404)
        # Linux SO_PEERCRED is independent of spoofable HTTP request headers.
        try:
            buf = self.connection.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12)
            _pid, uid, _gid = struct.unpack("3i", buf)
        except OSError:
            return self.error(403)
        if uid not in (0, 1000):
            return self.error(403)
        with self._gate_lock:
            now = time.monotonic()
            self._calls[:] = [t for t in self._calls if t > now - 60]
            if len(self._calls) >= MAX_CALLS_PER_MINUTE:
                return self.error(429)
            self._calls.append(now)
        try:
            body, link = fixed_read(self.path)
        except Exception:
            return self.error(503)
        if link and ("\r" in link or "\n" in link or len(link) > 2048):
            return self.error(503)
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        if link:
            # Link is only metadata for the pinned page-count verification.
            self.send_header("Link", link)
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        self.error(405)

    def do_PUT(self):
        self.error(405)

    def do_DELETE(self):
        self.error(405)


def start():
    if os.name != "posix" or os.geteuid() != 0:
        raise RuntimeError("ROOT_ONLY_UNIX_SERVICE")
    s = SOCKET_DIR.lstat()
    if not stat.S_ISDIR(s.st_mode) or s.st_uid != 0 or s.st_gid != 1000 or stat.S_IMODE(s.st_mode) != 0o750:
        raise RuntimeError("SOCKET_PARENT_ROOT_CUSTODY_DENIED")
    if SOCKET_FILE.exists() or SOCKET_FILE.is_symlink():
        st = SOCKET_FILE.lstat()
        if not stat.S_ISSOCK(st.st_mode) or st.st_uid != 0:
            raise RuntimeError("SOCKET_PATH_TAMPERED")
        probe = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        try:
            probe.settimeout(0.5)
            probe.connect(str(SOCKET_FILE))
            raise RuntimeError("SOCKET_SERVICE_ALREADY_RUNNING")
        except (ConnectionRefusedError, FileNotFoundError):
            SOCKET_FILE.unlink()
        finally:
            probe.close()
    with Server(str(SOCKET_FILE), Handler) as service:
        os.chown(SOCKET_FILE, 0, 1000)
        os.chmod(SOCKET_FILE, 0o660)
        print("ISSUE1947_FIXED_READ_ONLY_UNIX_GITHUB_TRANSPORT=READY", flush=True)
        service.serve_forever(poll_interval=0.5)


if __name__ == "__main__":
    start()
