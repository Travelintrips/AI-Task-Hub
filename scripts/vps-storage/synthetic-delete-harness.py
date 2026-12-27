#!/usr/bin/env python3
"""Synthetic-only deletion permit state machine. Never connects to host resources."""
import hashlib
import hmac
import json
import re
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

CATEGORIES = {"docker-images", "dev-artifacts"}
UUIDISH = re.compile(r"[a-f0-9]{32,64}")


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()


def fingerprint(category, identity, version):
    if category not in CATEGORIES or not isinstance(identity, str) or not identity or len(identity) > 512:
        raise ValueError("invalid resource identity")
    return hashlib.sha256(canonical({"category": category, "identity": identity, "version": version})).hexdigest()


def sign_test_permit(payload, key):
    """Test fixture helper only; production authority must use separately held signing keys."""
    return hmac.new(key, canonical(payload), hashlib.sha256).hexdigest()


@dataclass
class SyntheticStore:
    root: Path
    docker_images: dict
    artifacts: dict

    @classmethod
    def create(cls, root):
        root = Path(root).resolve()
        return cls(root, {}, {})

    def add_artifact(self, name, content):
        if not re.fullmatch(r"synthetic-[a-f0-9]{8}\\.tmp", name):
            raise ValueError("synthetic artifact name required")
        path = self.root / name
        path.write_bytes(content)
        self.artifacts[str(path)] = hashlib.sha256(content).hexdigest()
        return str(path)

    def add_image(self, image_id):
        if not UUIDISH.fullmatch(image_id):
            raise ValueError("synthetic image id required")
        self.docker_images[image_id] = True
        return image_id

    def delete(self, category, identity, expected_fingerprint):
        if category == "docker-images":
            if identity not in self.docker_images:
                raise ValueError("synthetic image not found")
            current = fingerprint(category, identity, "present")
            if not hmac.compare_digest(current, expected_fingerprint):
                raise ValueError("resource fingerprint changed")
            del self.docker_images[identity]
            return
        if category == "dev-artifacts":
            path = Path(identity)
            if path.parent != self.root or path.is_symlink() or not path.is_file():
                raise ValueError("artifact outside synthetic root")
            current_digest = hashlib.sha256(path.read_bytes()).hexdigest()
            current = fingerprint(category, identity, current_digest)
            if not hmac.compare_digest(current, expected_fingerprint):
                raise ValueError("resource fingerprint changed")
            path.unlink()
            self.artifacts.pop(identity, None)
            return
        raise ValueError("unsupported category")


class SyntheticPermitExecutor:
    """Only operates on SyntheticStore; no Docker CLI, host path, socket or shell."""
    def __init__(self, store, signing_key, now=lambda: datetime.now(timezone.utc)):
        self.store = store
        self.signing_key = signing_key
        self.now = now
        self.consumed = set()
        self.receipts = []

    def execute(self, envelope, expected_actor, expected_approver):
        if not isinstance(envelope, dict) or set(envelope) != {"payload", "signature"}:
            raise ValueError("invalid permit envelope")
        payload, signature = envelope["payload"], envelope["signature"]
        if not isinstance(payload, dict):
            raise ValueError("invalid permit payload")
        required = {"environment", "category", "identity", "fingerprint", "actor", "approver",
                    "previewDigest", "nonce", "issuedAt", "expiresAt", "reason"}
        if set(payload) != required:
            raise ValueError("invalid permit schema")
        expected = sign_test_permit(payload, self.signing_key)
        if not isinstance(signature, str) or not hmac.compare_digest(signature, expected):
            raise ValueError("invalid permit signature")
        if payload["environment"] != "CST-DEV" or payload["actor"] != expected_actor or payload["approver"] != expected_approver:
            raise ValueError("environment or identity mismatch")
        if payload["actor"] == payload["approver"]:
            raise ValueError("independent approver required")
        if payload["category"] not in CATEGORIES or not isinstance(payload["reason"], str) or not payload["reason"].strip():
            raise ValueError("invalid action scope")
        nonce = payload["nonce"]
        if not isinstance(nonce, str) or not UUIDISH.fullmatch(nonce) or nonce in self.consumed:
            raise ValueError("permit replay or invalid nonce")
        issued = datetime.fromisoformat(payload["issuedAt"])
        expires = datetime.fromisoformat(payload["expiresAt"])
        now = self.now()
        if issued.tzinfo is None or expires.tzinfo is None or expires <= issued or (expires-issued).total_seconds() > 300:
            raise ValueError("invalid permit lifetime")
        if now < issued or now >= expires:
            raise ValueError("permit expired or not yet valid")
        if not re.fullmatch(r"[a-f0-9]{64}", str(payload["previewDigest"])) or not hmac.compare_digest(
                str(payload["fingerprint"]), fingerprint(payload["category"], payload["identity"],
                    "present" if payload["category"] == "docker-images" else self.store.artifacts.get(payload["identity"], "missing"))):
            raise ValueError("preview or resource fingerprint mismatch")
        # Consume before touching the synthetic store. A failed action is not replayable.
        self.consumed.add(nonce)
        self.receipts.append({"phase": "intent", "nonce": nonce, "category": payload["category"]})
        self.store.delete(payload["category"], payload["identity"], payload["fingerprint"])
        self.receipts.append({"phase": "complete", "nonce": nonce, "category": payload["category"]})
        return {"status": "deleted-synthetic-only", "nonce": nonce}


def build_envelope(payload, key):
    return {"payload": payload, "signature": sign_test_permit(payload, key)}
