#!/usr/bin/env python3
"""Host-side, read-only GitHub lookup for the approved DEV audit snapshot.

Uses an already-authorized gh session, never runs Git in artifact directories,
and prints a metadata proposal to stdout. Does not install it or change runtime.
A repository match is informational, not evidence of deployment/ownership/ACK.
"""
import importlib.util
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

spec = importlib.util.spec_from_file_location("inventory", Path(__file__).with_name("inventory.py"))
inventory = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inventory)
AUDIT, COMMIT, METADATA_REPO = inventory.AUDIT, inventory.COMMIT, inventory.METADATA_REPO
artifact_items, parse_metadata, read_root_json = inventory.artifact_items, inventory.parse_metadata, inventory.read_root_json


def github_api(endpoint, paginate=False):
    command = ["gh", "api", "--hostname", "github.com"]
    if paginate:
        command.append("--paginate")
    command.append(endpoint)
    raw = subprocess.check_output(command, text=True, timeout=45, stderr=subprocess.DEVNULL)
    if not paginate:
        return json.loads(raw)
    # Older gh versions concatenate JSON pages without --slurp.
    pages, decoder = [], json.JSONDecoder()
    raw = raw.lstrip()
    while raw:
        page, end = decoder.raw_decode(raw)
        pages.append(page)
        raw = raw[end:].lstrip()
    return pages


def build_metadata(audit, now, lookup=github_api):
    # Validate entire audit before any network operation; do not measure disk.
    artifact_items(audit, now, measure=lambda path: "Not measured")
    cache, rows = {}, []
    for row in audit["rows"]:
        sha = row.get("commit")
        if not isinstance(sha, str) or not COMMIT.fullmatch(sha):
            continue
        if sha not in cache:
            prefix = "repos/" + METADATA_REPO + "/commits/" + sha
            try:
                commit = lookup(prefix)
                if commit["sha"] != sha:
                    raise ValueError("GitHub SHA mismatch")
                date = commit["commit"]["committer"]["date"]
                msg = commit["commit"]["message"].splitlines()
                subject = "".join(c for c in (msg[0] if msg else "") if c.isprintable())[:110]
                pages = lookup(prefix + "/pulls?per_page=100", paginate=True)
                if not isinstance(pages, list) or any(not isinstance(page, list) for page in pages):
                    raise ValueError("Invalid GitHub association")
                numbers = set()
                for page in pages:
                    for pr in page:
                        if pr["base"]["repo"]["full_name"] != METADATA_REPO:
                            raise ValueError("Unexpected PR repository")
                        n = pr["number"]
                        if type(n) is not int or not 0 < n < 100000000:
                            raise ValueError("Invalid PR number")
                        numbers.add(n)
                cache[sha] = (date, subject, next(iter(numbers)) if len(numbers) == 1 else None)
            except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError, AttributeError, IndexError):
                cache[sha] = None
        match = cache[sha]
        if match:
            date, subject, pr = match
            rows.append({"path": row["path"], "commit": sha, "committedAt": date,
                         "subject": subject, "pr": pr})
    value = {"version": 1, "source": "github-api", "repository": METADATA_REPO,
             "retrievedAt": now.isoformat(), "rows": rows}
    parse_metadata(value, now)
    return value


if __name__ == "__main__":
    try:
        print(json.dumps(build_metadata(read_root_json(AUDIT, 2_000_000),
                                        datetime.now(timezone.utc)), ensure_ascii=False))
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        sys.exit("Metadata proposal unavailable; no output published")
