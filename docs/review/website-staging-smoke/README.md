# One fictional CRM staging check for PR 133

Dalbir approved private staging setup and one direct fictional receiver request on 24 November 2026. The reserved reference is `ea675a41-993b-499c-899c-23fa4950db46`. The timestamp inside the fictional fixture is fixed to make its payload reproducible. At execution, the authorised sender signs the request with the current time.

## Verify the reserved input

| Check | Expected SHA-256 |
| --- | --- |
| [Exact enquiry.json bytes](https://github.com/dalbirrahala-byte/free-energy-help-ai-os/pull/133#issuecomment-7130851568) | `77c176d02a1cceca52a15c8f3de2410b9b7643ec0cc133e40ac33188ce1f04a8` |
| [PostgreSQL UTF-8 jsonb::text](https://github.com/dalbirrahala-byte/free-energy-help-ai-os/pull/133#issuecomment-7151190267) | `dee97b1c1601f30d26b6da3b3ed46b38dbcb4f202e59780f60466f2a9a0a2909` |

Check the exact file and UUID before signing. Compare the committed receipt with the second digest. Whitespace alone can change the file hash. Stop on any mismatch and reconcile with the original handoff. Do not regenerate the pins to make a changed fixture pass.

## Local rehearsal

With Node 24, libseccomp and an already-installed PGlite module, run from the repository root:

```sh
python3 docs/review/website-enquiry-intake/tests/deny-network.py "$(command -v node)" --no-warnings docs/review/website-staging-smoke/rehearse.mjs /absolute/path/to/pglite/dist/index.js
```

The rehearsal uses an in-process receiver, disposable PostgreSQL-compatible storage and a fictional signing value. It checks the full payload digest, returned lead ID, four business answers, skipped SMS choice and correlated audit after commit. It cannot connect to a hosted destination. The local schema and privileges model only this rehearsal.

## Hosted handoff

1. The CRM maintainer records the private receiver address, reviewed and deployed revision, isolated database identifier, existing scoped receipt and Inbox observer, and evidence of disabled provider dispatch. Confirm the protected route review before setting up the target. Keep connection strings and keys out of GitHub. Source review alone does not identify an environment.
2. Assign one executor. Reconcile the handoff and attempt ledger with the maintainer. Any possible prior start, conflicting executor or ambiguous history requires read-only reconciliation, even after a rollback or an empty result. Before the first attempt, have the authorised observer check the reserved reference on the isolated primary as described below.
3. With the private setup verified, that executor records the start against the reserved reference and submits the exact fictional JSON once through the authenticated direct receiver. Use the reviewed server-side signing path. Keep the public form, mail, SMS and advertising systems out of the test. No automatic retries or redirects.
4. Record the HTTP outcome and returned reference and lead ID. Use a separate scoped read to match the committed receipt, exact payload digest, lead ID and intake audit. An authorised operator opens that same lead in the staging CRM Inbox and verifies its four answers. Record only redacted identifiers, pass/fail results and the absence of dispatch from scoped staging evidence.
5. After a timeout, lost reply or inconsistent result, retain the original reference and reconcile read-only. Close the one-request test path after the exercise, preserving its evidence. A successful direct check proves the staging CRM leg. The published website and its two emails require their own end-to-end verification.

## Check for prior evidence

Use the [status-only query](../website-enquiry-intake/tests/native/prior-evidence.sql) with the reserved UUID bound as `$1` in a fresh `READ COMMITTED READ ONLY` transaction. Confirm the destination independently. Stop on errors, unexpected results or insufficient visibility. Seek scoped custodian evidence without expanding access.

| Result | Action |
| --- | --- |
| `hold_context` or `hold_visibility` | Resolve the reference, transaction, primary or row visibility issue with the custodian. |
| `hold_prior_evidence` | Reconcile the receipt or audit read-only, including any partial evidence. |
| `hold_in_flight` | The matching advisory lock may indicate an active intake. Hold and reconcile with the executor. |
| `no_receipt_or_audit_in_snapshot` | Neither row was visible and no matching lock was observed. Check the independent ledger and exclusive assignment. This result alone never permits a request. |

The lock check follows the reviewed ingestion function’s UUID hash. A collision can cause a conservative hold. Lock observation and the statement snapshot are separate. An attempt may still be upstream or commit between observations. Neither `unconfirmed` nor `audit_visibility_unconfirmed` from the [post-commit lookup](../website-enquiry-intake/tests/native/receipt-reference.sql) proves absence.

## Verify the current CRM fields

After the attempt, start a new transaction on the verified primary with `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`. Keep the lead ID and both checks on that same connection and snapshot. End with `ROLLBACK`. If the session is lost, discard partial results. Never combine a receipt from one snapshot with fields from another. A concurrent edit could make both appear to pass when neither snapshot supports that conclusion. Run the [receipt and audit lookup](../website-enquiry-intake/tests/native/receipt-reference.sql) and [current field comparison](current-fields.sql) together under the approved observer scope. Bind the original UUID to both and the independent PostgreSQL digest above as `$2` to the second. The comparison uses PostgreSQL 16 or later and returns a status only. Its [original SQL](https://github.com/dalbirrahala-byte/free-energy-help-ai-os/pull/133#issuecomment-7122948766) has SHA-256 `a35dbe1d300210c3a4a4afb933eaddbd18ee13cd649626a85befccc4c0cb7837`.

Require both `correlated` and `original_and_current_payload_fields_match`. A receipt can stay correlated after a lead is edited. A digest match can coexist with a conflicting audit. Hold any other result or error for read-only reconciliation. The separate lead ID, Inbox and dispatch checks in step 4 still apply.

## Check what the Inbox operator can see

Before any attempt, identify the deployed Inbox view and verify the observer's scope independently. A dashboard can read leads, tasks, activities, customers and sites. Detail can also load scoring and duplicate candidates. Only open these views if all reads are confined to the approved fixture. Never broaden access or substitute a privileged session. The separate Mission Control proposal in #114 is an attention list. Its count, ranking and visible cards cannot establish whether a particular enquiry was saved.

After the custodian confirms the receipt and fields above, an operator with an existing scoped SQL path matching the Inbox identity and policies can use the optional [lead visibility check](../website-enquiry-intake/tests/native/lead-visibility.sql) on the verified PostgreSQL 16+ primary. Start a fresh `READ COMMITTED READ ONLY` transaction. Bind the original lower-case UUID and the custodian's exact decimal receipt lead ID as text, then roll back. The query reads only the matching lead under row security and returns one status. It requires no receipt access.

- `reference_visible` confirms the Website lead ID and UUID in this reader's snapshot. Verify the actual Inbox link against the exact decimal ID and the detail against the UUID and four answers. Hold a missing card or rounded ID. Never guess another link.
- `visibility_unconfirmed` covers hidden, missing and mismatched rows. A successful empty list can look identical in each case. If you see this result, `hold_reference`, `hold_context`, an error or inconsistent views, reconcile read-only with the custodian. Never resubmit.

For an offline UI regression, render Leads with an empty successful result and confirm it describes only visible records. A failed read must show the load error and a rejected-only list must explain its filter. A rollback to earlier wording does not change the readback requirements.
