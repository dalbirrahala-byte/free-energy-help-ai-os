# Health Check draft route wiring

This package targets the route and form anchors in the Airo source excerpt for draft `8bf854b`. The full editable Airo files and deployed build identity are pending. This repository stores the routing change for review.

Generate the dedicated backend files from this commit in a disposable checkout for source review.

```sh
python3 docs/review/website-health-check-wiring/backend-patch.py > feh-health-check.patch
git -C /path/to/disposable-airo-checkout apply --check "$PWD/feh-health-check.patch"
```

The generated patch contains new files only. Inspect it alongside the complete editable draft. It retains the existing shared quote handler, store and schema. The dedicated handler has a separate store and table mapping, uses the existing website database client and email adapter, and imports the archived disabled CRM handoff. No website schema migration is included. Confirm the physical website table supports the new mapping before release. Reconcile any path collision before applying a patch in a disposable draft. The archived and published website revisions may differ.

- In `src/server/entry.ts`, preserve `POST /api/quote` and add `POST /api/health-check/quote` bound to `verifiedEnquiry` from the new `./api/health-check/POST` module.
- In `src/pages/business-energy-health-check.tsx`, preserve validation, the four submitted answers and the visitor’s optional SMS choice. For the browser integration, replace the old UUID allocation, hold write and fetch with one call to `submitHealthCheckQuote`. Follow the caller and rollback steps below.
- Keep `postcode`, `energyType`, `contractEnd` and `annualSpend` in the existing `businessAnswers` projection. The candidate's `business_answers` column is a website schema prerequisite. Review its presence and compatibility on the actual draft schema. Use disposable data for regression checks.
- Apply these changes to the unpublished draft. Return the exact source SHAs and changed files for independent review. Runtime receiver approval and a scoped readback of an existing synthetic reference are separate gates.

The exported `wireHealthCheck(entry, healthCheckForm)` applies the two routing edits to source strings and refuses missing, duplicate or already-wired anchors. It leaves the browser payload untouched. Run the fixture in Linux with Node 24, Python and libseccomp.

```sh
python3 docs/review/website-enquiry-intake/tests/deny-network.py "$(command -v node)" docs/review/website-health-check-wiring/wire-health-check.test.mjs
```

`verify-draft.py` checks a comparison containing those two routing edits and the exact backend additions. Run it on that intermediate snapshot. It can pass with the original browser submission logic still in place. Review the completed browser integration separately on the full editable draft.

## Check the server binding offline

The generated `verifiedEnquiry` route keeps CRM disabled. The same server module exports
`createHealthCheckHandler(client, openFresh)` for isolated composition. The factory
uses the signed sender and committed MySQL attempt store. Construct it once per
binding. Each call to `openFresh` must return a new, exclusively owned connection
to the same website database as the enquiry store. Never supply a shared pool
connection, request fields or a surrounding transaction. This draft supplies no
runtime transport, credentials, connection opener or route switch.

Run `sh docs/review/website-health-check-wiring/test-dedicated-receipt.sh /absolute/path/to/@electric-sql/pglite/dist/index.js`
with installed PGlite, Node 24, Python, Git and libseccomp. The test injects an
in-process receiver and mock MySQL connections. It checks both email calls precede
a committed claim and reopens disposable CRM storage. If the claim commit reply
is lost, expect no transport. If the finish commit reply is lost, reconcile even
when the website row says sent. Never replay either case. A runtime binding needs
separate review and authority for its target, identity, transport and rollback.
Keep the disabled export on rollback and reconcile outstanding references read-only.

The dedicated store accepts only sent or failed outcomes for owner and
visitor mail. Its email helper rejects CRM status writes. The committed
attempt store owns CRM transitions. The dedicated module omits the shared
store’s bulk pending lookup because the table also holds older enquiries
and rows where owner notification failed. Never use pending status to
select enquiries for delivery.

### Verify the generated handlers against disposable databases

In the PR #133 native MySQL job, `quote-duplicate.test.mjs` runs
`native-route.fixture.mjs` after the existing shared form checks. The runner
applies the website patch and extracts the proposed Next factory and
PostgreSQL binding in a temporary directory. The test calls both handlers in process. It uses the
archived browser helper, mock mail, Unix-only MySQL and a restricted login
to disposable PostgreSQL. It checks the TLS options before substituting a
private Unix socket. The pinned driver, reserved session, eligibility query
and transaction store run together. This check cannot verify hosted TLS,
deployed credentials or actual Inbox access.

| PostgreSQL result | Website CRM status | Expected CRM readback |
| --- | --- | --- |
| Confirmed commit | sent | One matching lead, receipt and audit |
| Commit succeeded, database reply lost | uncertain | One matching lead, receipt and audit |
| Rollback substituted at commit | uncertain | No lead, receipt or audit |
| Connection closed after intake SELECT | uncertain | No lead, receipt or audit |
| Database or login mismatch, or asynchronous commit | uncertain | Eligibility query only, no intake transaction |

The seven database cases above preserve the website confirmation and both
mock email calls. Two more cases check what happens when mail fails.

| Mock mail failure | Website and browser | CRM reconciliation |
| --- | --- | --- |
| Owner notification fails | HTTP 500 with the saved reference. Keep the browser hold and skip visitor mail. | No CRM attempt. The pending row does not authorise a retry. |
| Visitor acknowledgement fails and the CRM commit reply is lost | HTTP 201 confirms the website save. Owner status is sent and visitor status is failed. | Keep CRM status uncertain. Reconstruct the payload from the saved MySQL row and check its digest, linked lead and audit against the same reference. |

For each committed Health Check, the disposable test derives the expected digest
from the saved MySQL row. It checks the exact lead ID, receipt, audit and
[current fields](../website-staging-smoke/current-fields.sql) in one fresh
read-only snapshot. After verifying the combined visitor failure and lost reply,
it removes the fictional annual spend. A separate connection restores that
answer and invalidates the audit in a single commit between the two checks.
The first snapshot must flag the missing answer and the next must flag the
incomplete audit. These edits belong only in the disposable test cluster.

Both an overlapping click and a later click must produce no further POST.
A matching receipt cannot prove mail delivery or clear a hold. Reconcile
each outcome separately without replay. The rendered list and detail
checks cover local fixtures only.

## Check the editable draft before changing its route

Run the read-only preflight on the complete, unwired Airo draft files at a recorded commit. It parses the TypeScript source and tries the route edit in memory. Use this entry point to check the request mapping before applying the route change. It writes no files and never imports the website application. Supply an already-installed TypeScript compiler.

```sh
python3 docs/review/website-enquiry-intake/tests/deny-network.py "$(command -v node)" \
  docs/review/website-health-check-wiring/preflight.mjs \
  /absolute/path/to/typescript/lib/typescript.js \
  /absolute/path/to/airo/src/server/entry.ts \
  /absolute/path/to/airo/src/pages/business-energy-health-check.tsx
```

The check recognises the reported draft's direct form construction. It looks for the UUID generator, SMS state, four named form controls, and the dedicated POST serialising that body. Within `handleSubmit`, it expects direct `fd.get` reads, the existing SMS choice and a request object used only for serialisation. Extra uses, including aliases and nested callbacks, require source review. Check the surrounding component separately for an unselected initial SMS state, accurate controls and no second submit path. A pass establishes the checked syntax only. Use the rendered form and isolated handler integration tests to confirm actual control values, saved answers and email behaviour. The hosted CRM check has its own approval and reserved reference.

Run `sh docs/review/website-health-check-wiring/test-backend.sh` from the review commit for the isolated two-route rehearsal. It applies and reverses the add-only patch in a temporary checkout. It uses the archived quote handler, mock website database and email adapters. For a draft rollback, restore the recorded route and form versions together before removing the additive modules. Retain saved rows and outstanding references. Keep CRM transport disabled during draft checks.

The earlier seven-case combined integration fixture models the two routes with named exports from a single test bundle. Use its signed receiver evidence at the recorded revision. The separate-backend rehearsal above resolves both new module paths and exercises the disabled binding. The actual Airo build and private staging receiver still need verification.

## Keep one reference for the Health Check form

The route-only comparison covers the fetch URL and four field mappings. For the editable Airo draft, use the archived `submitHealthCheckQuote(body, dependencies)` browser helper in the Health Check submit handler. Keep the existing form validation and body fields, including `source: 'health-check-form'`. Give the helper the tab’s session storage, UUID generator and same-origin POST transport. It owns reference allocation and posts to the dedicated handler. Read `readHealthCheckAttempt(storage)` on mount. Show the stored reference for a held or saved enquiry. Treat a held result as requiring reconciliation and an unavailable result as blocked. A saved result confirms the website receipt. The CRM delivery state has its own receipt.

Pass the existing conversion callback as `recordConversion`. Remove the caller’s pre-submit `writeAttempt`, success-path `clearAttempt()` and second conversion call. Leaving the old pre-write in place can block the first submission. Clearing the marker after success removes the earlier form’s protection on rollback. [Offline caller checks](https://github.com/dalbirrahala-byte/free-energy-help-ai-os/pull/133#issuecomment-7156657159).

Verify the actual draft component with two overlapping events and a same-tab reload after a lost reply. Check that the owner notification and visitor acknowledgement each run once and that the four answers reach the same CRM reference. For a rollback, restore the previous form and route together and retain all held references for read-only reconciliation.

The supplied excerpt for Airo draft `8bf854b` uses `feh_hc_attempt` with a UUID and boolean `inFlight`. Both boolean values hold the original reference. The candidate writes that same record before posting and keeps it when the reply is lost. A confirmed website save also records the matching saved receipt for the candidate UI. Malformed or conflicting references block submission. Preserve both keys when switching builds. Before rollback, verify that the target component restores the original reference and blocks submission with either value of `inFlight`. The reported published version `ed01277` lacks that guard. Verify the rollback form with a held tab in the isolated draft before making a release decision.

For a rollback form that recognises only `feh_hc_attempt`, a tab holding just `feh.health-check.quote.v1` can appear ready even after a save or lost reply. The offline browser rehearsal includes that earlier behaviour as a control. In the editable rollback form, use `readHealthCheckAttempt` from the reviewed candidate when restoring the screen and again at the start of submit. Continue the existing submit path only for `ready`. Preserve stored references and show the returned receipt or hold for all other states.

Before choosing a rollback revision, repeat the browser rehearsal against that exact form. Check a saved or held receipt with only the newer key, a hold with only the earlier key, and a hold arriving between render and click. Each must preserve the reference with zero sends. In a fresh synthetic tab, verify one owner notification and one visitor acknowledgement using the isolated handler and email doubles.
