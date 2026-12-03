# B001-06 recovery coordinator overlay (source-only)

The original B001-06 VPS state.json is an immutable historical record of the first claim and an uncompleted native-initial intent. Its original lease has expired. The normal frozen CLI must not overwrite that initial-claim result or automatically invoke the old native intent.

This pure helper derives a **separate recovery state candidate** only from a real, separately authorized no-effect reclaim receipt, an independent readback matching the new claim fence, the original journal, and an exact root release. It is not an executor. It never calls the API or DELL, writes files, creates claims, or grants approval. Negative tests reject an unexpired original lease, old native result, reused token, changed source/identity, inadequate new lease budget, unexpected callback, and mismatched receipts.

A future root-only adapter must store the original state bytes/hash unchanged in protected custody, write any successor overlay in its own protected state directory, independently verify the live reclaimed lease and receipt, and use the existing frozen B006 coordinator against that successor state only. It must not mutate the original state or accept synthetic fixture data as live proof.

The DELL native worker still reads the fixed initial-instruction.json path. A separate, reviewed, one-time DELL handoff/custody procedure is therefore required to preserve the expired original instruction bytes before staging the new authorized handoff. Until that procedure and a new owner-approved source snapshot are verified, **do not enable reclaim or launch a native run**.

This proposal has no runtime flag, credential, migration, database write, worker execution, or PROD effect.
