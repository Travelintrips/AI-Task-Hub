"""Fail-closed loader for the root-owned CST-DEV VPS Storage public trust file."""
import base64
import hashlib
import json
import os
import re
import stat
from pathlib import Path

DEFAULT_TRUST_CONFIG = "/etc/ai-task/vps-storage-deletion/trusted-keys.json"
SPKI_ED25519_PREFIX = bytes.fromhex("302a300506032b6570032100")
HEX_SHA256 = re.compile(r"^[0-9a-f]{64}$")
KEY_ID = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


def reject_duplicate_members(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON member")
        result[key] = value
    return result


def load_trust_config(path=DEFAULT_TRUST_CONFIG, expected_uid=0):
    path = Path(path)
    if not path.is_absolute():
        raise ValueError("absolute trust config path required")
    parent = path.parent.lstat()
    if (not stat.S_ISDIR(parent.st_mode) or stat.S_ISLNK(parent.st_mode)
            or parent.st_uid != expected_uid or stat.S_IMODE(parent.st_mode) != 0o750):
        raise ValueError("trust config directory custody invalid")
    before = path.lstat()
    if (not stat.S_ISREG(before.st_mode) or stat.S_ISLNK(before.st_mode)
            or before.st_uid != expected_uid or before.st_nlink != 1
            or stat.S_IMODE(before.st_mode) not in (0o400, 0o440)
            or before.st_size < 1 or before.st_size > 16384):
        raise ValueError("trust config file custody invalid")
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0)
    fd = os.open(str(path), flags)
    try:
        current = os.fstat(fd)
        if (not stat.S_ISREG(current.st_mode) or current.st_ino != before.st_ino
                or current.st_dev != before.st_dev or current.st_uid != expected_uid
                or current.st_nlink != 1 or stat.S_IMODE(current.st_mode) not in (0o400, 0o440)):
            raise ValueError("trust config changed during open")
        chunks = []
        total = 0
        while True:
            chunk = os.read(fd, 4096)
            if not chunk:
                break
            total += len(chunk)
            if total > 16384:
                raise ValueError("trust config too large")
            chunks.append(chunk)
        raw = json.loads(b"".join(chunks).decode("utf-8"), object_pairs_hook=reject_duplicate_members)
    finally:
        os.close(fd)

    if (not isinstance(raw, dict) or set(raw) != {"version", "environment", "keys"}
            or type(raw["version"]) is not int or raw["version"] != 1 or raw["environment"] != "CST-DEV"
            or not isinstance(raw["keys"], list) or not 1 <= len(raw["keys"]) <= 8):
        raise ValueError("trust config schema or scope invalid")
    seen = set()
    for item in raw["keys"]:
        if (not isinstance(item, dict)
                or set(item) != {"keyId", "algorithm", "publicKeyPem", "fingerprintSha256"}
                or not isinstance(item["keyId"], str) or not KEY_ID.fullmatch(item["keyId"])
                or item["keyId"] in seen or item["algorithm"] != "Ed25519"
                or not isinstance(item["publicKeyPem"], str) or len(item["publicKeyPem"]) > 4096
                or not isinstance(item["fingerprintSha256"], str)
                or not HEX_SHA256.fullmatch(item["fingerprintSha256"])):
            raise ValueError("trust key entry invalid")
        seen.add(item["keyId"])
        pem = item["publicKeyPem"].strip().splitlines()
        if len(pem) < 3 or pem[0] != "-----BEGIN PUBLIC KEY-----" or pem[-1] != "-----END PUBLIC KEY-----":
            raise ValueError("public key PEM invalid")
        der = base64.b64decode("".join(pem[1:-1]), validate=True)
        if len(der) != len(SPKI_ED25519_PREFIX) + 32 or not der.startswith(SPKI_ED25519_PREFIX):
            raise ValueError("trusted public key must be Ed25519 SPKI")
        if hashlib.sha256(der).hexdigest() != item["fingerprintSha256"]:
            raise ValueError("trusted public key fingerprint mismatch")
    return {"environment": "CST-DEV", "keyCount": len(seen)}
