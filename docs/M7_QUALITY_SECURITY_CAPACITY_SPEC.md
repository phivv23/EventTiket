# M7 quality, security and capacity specification

## Release boundary

M7 proves the repository and isolated runtime behave safely under abuse,
concurrency and dependency interruption. It does not treat a localhost benchmark,
mock PayOS response or local Docker restart as evidence for a commercial venue or
managed cloud provider.

M7 repository engineering may pass while the commercial gate remains blocked by
the target-environment rows in `docs/M7_EXTERNAL_GATES.md`.

## Security invariants

1. Access JWTs contain no email, wallet address or mutable role claim, and both
   access and refresh tokens pin algorithm, issuer and audience.
2. Reused refresh tokens, inactive users and role escalation are rejected.
3. Organizer and staff operations are scoped to their event/gate. A role alone
   never grants access to another organizer's event.
4. Waiting-room admission is verified by the API before a general-sale checkout;
   a frontend flag cannot bypass the queue.
5. PayOS credentials, access passes, full identity numbers and bank account
   numbers never enter logs or API responses that do not require them.
6. Attendee CSV output masks identity numbers and neutralizes spreadsheet formula
   injection.
7. Webhooks use raw-body signature verification and remain idempotent under replay.
8. Errors, health endpoints and metrics never disclose stack traces or connection
   details in pilot/production.

## Resilience and concurrency matrix

| Scenario | Repository evidence |
| --- | --- |
| Last inventory, two buyers | M7 MySQL integration; exactly one order succeeds |
| Duplicate webhook | Existing 100-way idempotency regression |
| Two worker claims / crash after broadcast | M3 durable delivery integration and recovery tests |
| Two scanners / QR replay | M4 two-gate integration and domain tests |
| Same resale listing | M5 escrow/settlement integration |
| Redis unavailable | `/live` stays healthy, `/ready` fails within a bounded deadline and recovers |
| RPC timeout/replacement/reorg | M3 delivery and reconciliation tests |
| MySQL restore and image rollback | M6 restore and M6 -> M5 -> M6 evidence |

## Engineering capacity gate

The repository load runner records request count, throughput, error ratio and p50,
p95 and p99 latency. CI runs a bounded liveness saturation smoke to catch runtime
regressions. It is not the R1 commercial capacity result.

Commercial capacity requires two runs at two times the approved R1 forecast using
authenticated checkout and check-in traffic on the target topology. The report
must identify the first saturated dependency, safe operating ceiling and rollback
threshold.

## Automated release gates

- Backend, frontend and contract suites pass.
- M2–M7 MySQL/Redis integrations pass.
- Dependency audit has no unresolved high/critical finding.
- Secret scan passes.
- Production Compose, Kubernetes render, restore and Docker smoke pass.
- Security regression and bounded readiness-chaos checks pass.
- Capacity smoke satisfies its declared local thresholds.
