# OpenClaw technical report intake preview (source only / HOLD)

Scope: issue #483, JOB-05 administrative review in CST-DEV. This is an offline text preview utility, not a native connector. A human obtains an actual report through an approved existing channel, reviews it for sensitive information, and may manually paste the preview into the existing issue. No report is fetched, posted or authenticated by this tool; it produces no machine-consumable decision, job event, grant, receipt, recommendation, or execution trigger.

## Local preview

Use only a human-exported plain-text report. The utility reads stdin and writes a quoted Markdown preview to stdout. It rejects empty text, oversized payloads and control characters. The preview labels the source and conclusions as unverified and keeps reported text in an indented code block. A human must separately establish reporter identity, evidence provenance, scope and decision. Never place credentials or operational authority in a report.

The tool has no network, storage, runtime, AI agent, database, dispatch or deployment integration. No permissions or global worker settings change. It does not implement automated OpenClaw communication or close custody Generation 3. Existing #564 diagnostic evidence and #565 administrative boundary hold.

## Verification / rollback

New isolated Node tests verify labeling, inert formatting, input bounds, negative cases and stdin preview. Existing mandatory DEV Verify remains unchanged except for adding the focused new test. Remove only these source/test/document and test-step additions to revert. No active DEV or PROD changes and no historical PASS test manually repeated. Actual OpenClaw recommendation still requires a real report.
