# B001-06 delivered-dispatch reconciliation

## Scope and observed condition

This is an operational adapter for the existing CST-DEV B001-06 journal. It does not alter the deployed application or the frozen worker source.

| Pin | Value |
| --- | --- |
| Project | CST-DEV, xssrfshdrtdfupgqwfdw |
| Batch | cca69bba-0582-474b-aec8-1c478afbf09e |
| Job | B001-06 |
| Existing bridge | 978fd789-c82f-487a-8a6c-ba5039f0bf5c |
| Callback | b00106-owner-978fd789-c82f-487a-8a6c-ba5039f0bf5c |
| Worker source | 3f4fd7d8bdfd9254e987b462eb93dc56da718299 |
| Deployed application | 2b508a8dcb0ce54fa9e927c6d3070e3110b1b447 |
| Release | b00106-dev-20261203-pr286 |
| Original journal SHA256 | c8b8c0eabb1372c9ce45c940631b03b69768d11a5aa2ad7af5c277b21f9646cf |
| Original plan hash | bda2e03ba35aee8903cb4bf143ef6fe5e3b5ff5285bf381f3a2e65c618ed7c8a |
| Owner-link readback SHA256 | 94d7ca3be785a3915937db5e2ba649a852c70488a31e1421fd74dc42f87ca59a |

The managed readback at 2026-12-03T10:57:51.352747Z showed:

- The dispatch outbox was created at 10:54:59.184683Z and became DELIVERED at 10:55:42.341262Z.
- The original journal's dispatch-claim was requested at 10:55:52.955Z and ended with B00106_HTTP_409, without a result.
- The original bridge remained QUEUED with no owner or worker lease. The batch remained PENDING with zero evidence.
- The only bridge receipt was JOB_CREATED, ID 2af70978-9e2b-4524-9df6-e921a9f29070, sender OPENCLAW, received at 10:53:18.958175Z. This equals the bridge creation time.
- The read-only process check at 10:58:31Z found no coordinator lock or active B6 coordinator.

These are historical diagnostic facts. The helper requires a new independent managed readback and authenticated GET responses at execution time.

## Why this reconciliation is valid

The frozen coordinator already reconciles an uncertain dispatch-confirm by reading the producer-authenticated batch queue and finding the exact bridge/external ID. The queue handler joins a DELIVERED outbox row, an exactly linked OPENCLAW bridge, the default company, and a PENDING batch job.

The frozen initial stage requires dispatch-confirm.result before it can make the separate official worker claim. It does not require a dispatch lease token.

This adapter therefore preserves the failed dispatch-claim entry byte-for-byte within the original journal history and appends only dispatch-confirm. The appended result is attributed to AUTHENTICATED_DELIVERED_QUEUE_READBACK and carries the hash of the actual readback evidence. Its input hash identifies this reconciliation evidence; it does not pretend that an HTTP dispatch claim or lease was received.

Calling the old dispatch stage again remains blocked by the unresolved original claim intent. Continue to the independently authorized initial stage only after root verifies the reconciliation receipt.

## Runtime boundaries

The default is disabled. Importing the module performs no I/O.

The executable has no directory, URL, environment-file, bridge, or source override. It uses:

- Fixed runtime directory /etc/ai-task/b00106-openai-solution, root-owned mode 0700.
- Fixed frozen checkout /opt/ai-task-b00106-source-20261203 at exact commit 3f4fd7d8bdfd9254e987b462eb93dc56da718299.
- Fixed canonical environment /etc/ai-task/development.env, read through the frozen protected-file parser.
- Only the selected producer credential. It never selects the receiver ACK credential.
- Only the existing producer queue and B6 preflight GET paths on 127.0.0.1:18181, with redirects disabled by the frozen client.

Before dynamic imports, it verifies the frozen HEAD, clean tracked status, explicit tracked-file inventory, and Git byte identity of every transitive runtime import. The frozen source/manifest checks then run again through assertSource.

The root release pins the exact helper commit and helper bytes. The helper's own source, test, and runbook must be tracked and match that commit.

No dispatch POST, native call, worker claim, database write, lease change, Owner action, or ACK is implemented here.

## Fresh managed readback

Only after source review and required CI succeed, the independent verifier captures and saves root-owned mode-0600 dispatch-reconciliation-readback.json. No credential or raw lease token belongs in this file.

Schema:

~~~json
{
  "kind": "B00106_DISPATCH_DELIVERY_READBACK",
  "version": 1,
  "verifier": "cst-dev-independent-source-verifier",
  "observedAt": "<ACTUAL_FRESH_MANAGED_DB_TIME>",
  "scope": {
    "batchId": "cca69bba-0582-474b-aec8-1c478afbf09e",
    "jobKey": "B001-06",
    "bridgeJobId": "978fd789-c82f-487a-8a6c-ba5039f0bf5c",
    "callbackId": "b00106-owner-978fd789-c82f-487a-8a6c-ba5039f0bf5c",
    "operationId": "978fd789-c82f-487a-8a6c-ba5039f0bf5c"
  },
  "batch": {
    "status": "PENDING",
    "evidenceCount": 0,
    "bridgeJobId": "978fd789-c82f-487a-8a6c-ba5039f0bf5c",
    "callbackId": "b00106-owner-978fd789-c82f-487a-8a6c-ba5039f0bf5c"
  },
  "bridge": {
    "id": "978fd789-c82f-487a-8a6c-ba5039f0bf5c",
    "source": "OPENCLAW",
    "externalId": "batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06",
    "status": "QUEUED",
    "owner": null,
    "leasePresent": false,
    "leaseUntil": null,
    "callbackId": null,
    "callbackReceivedAt": null,
    "resultVerifiedAt": null,
    "createdAt": "2026-12-03T10:53:18.958175Z"
  },
  "outbox": {
    "status": "DELIVERED",
    "triggerJobKey": "B001-05",
    "createdAt": "2026-12-03T10:54:59.184683Z",
    "deliveredAt": "2026-12-03T10:55:42.341262Z",
    "leasePresent": true,
    "leaseUntil": null
  },
  "receipts": [{
    "id": "2af70978-9e2b-4524-9df6-e921a9f29070",
    "kind": "JOB_CREATED",
    "sender": "OPENCLAW",
    "receivedAt": "2026-12-03T10:53:18.958175Z"
  }]
}
~~~

The schema example documents already observed identities. It is not a fresh observation and must not be copied with an invented timestamp. Read the actual current rows and receipts. Any claim, evidence, ownership, lease, closing result, new receipt, or identity drift blocks reconciliation.

The managed observation must remain at most 120 seconds old after both live GET requests. The helper requires exactly the same queued bridge in the authenticated queue, matching preflight configuration/scope, no active lease, no callback or verification, and no failure/solution/execution proof.

## Root release

Root reviews the exact source/CI, original journal, fresh managed readback and Owner link. Then root writes dispatch-reconciliation.release.json exclusively with mode 0600:

~~~json
{
  "kind": "B00106_DISPATCH_RECONCILIATION_RELEASE",
  "version": 1,
  "authorization": "ROOT_REVIEWED_DISPATCH_ADOPTION_ONLY",
  "scope": "<EXACT_SCOPE_OBJECT_ABOVE>",
  "sourceCommit": "3f4fd7d8bdfd9254e987b462eb93dc56da718299",
  "helperCommit": "<EXACT_REVIEWED_HELPER_COMMIT>",
  "helperSha256": "<ACTUAL_HELPER_FILE_SHA256>",
  "beforeJournalSha256": "c8b8c0eabb1372c9ce45c940631b03b69768d11a5aa2ad7af5c277b21f9646cf",
  "ownerLinkSha256": "94d7ca3be785a3915937db5e2ba649a852c70488a31e1421fd74dc42f87ca59a",
  "planSha256": "<ACTUAL_PLAN_FILE_SHA256>",
  "dbReadbackSha256": "<ACTUAL_FRESH_READBACK_FILE_SHA256>",
  "issuedAt": "<ACTUAL_ROOT_RELEASE_TIME>",
  "expiresAt": "<NO_MORE_THAN_300_SECONDS_AFTER_ISSUED_AT>"
}
~~~

The executable also requires the explicit local opt-in:

~~~sh
AI_TASK_DEV_B00106_RECONCILE_EXECUTE=true node scripts/dev/b00106-dispatch-delivery-reconcile.mjs --reconcile-approved-once
~~~

Run this from the exact reviewed helper checkout. The frozen worker checkout and deployed app remain unchanged.

## Durable order and uncertain outcomes

Under the existing coordinator lock, the helper validates all protected inputs and obtains both actual GET responses. It then:

1. Exclusively creates dispatch-reconciliation.intent.json and fsyncs it and the directory.
2. Exclusively saves original raw state bytes to dispatch-reconciliation-before.json.
3. Exclusively saves the attributed GET/managed evidence to dispatch-reconciliation-evidence.json.
4. Rechecks the original state hash and atomically writes the journal with only dispatch-confirm appended.
5. Reads the written journal back and verifies its exact hash.
6. Exclusively saves dispatch-reconciliation-receipt.json.

The original registration and failed claim entries remain unchanged. The original error is visible in coordinator inspection.

Any pre-existing intent, before-copy, evidence, or receipt refuses execution. A concurrent invocation cannot acquire the coordinator lock or become a second exclusive writer. An unknown outcome after the intent is durable must be inspected manually; never delete a lock/audit file, reset an intent, overwrite evidence, invent a dispatch response, or retry blindly.

A successful receipt records DELIVERED_ADOPTED_FROM_READBACK, before/after journal hashes, evidence hash, and explicit false values for HTTP mutation and worker claim. Root should read that receipt and journal before authorizing the separate official initial claim.

## Verification

Run only the focused injected suite while developing this adapter:

~~~sh
node --test scripts/dev/b00106-dispatch-delivery-reconcile.test.mjs
~~~

Fixtures use isolated in-memory files and injected GET/lock/write adapters. They do not invoke fixed-directory runtime stages or read actual credentials. The DEV Verify workflow runs this suite as its own step.

B4/B5, the app deployment, the frozen worker, the original outbox, and the actual B6 bridge are not test fixtures.
