# M7 quality, security and capacity runbook

M7 separates repository engineering evidence from commercial evidence. Passing
this runbook authorizes an R0 rehearsal only; it does not authorize mainnet,
real-money settlement or an unattended event.

## 1. Verify the release-gate inventory

```bash
node backend/scripts/verify-m7-gates.js
npm --prefix backend test
npm --prefix frontend run build
npm --prefix contracts test
```

`quality/m7-gates.json` is the machine-readable source of truth. Automated rows
must point to repository evidence. External rows may only be `NOT_RUN` or `OPEN`
until a named operator attaches target-environment evidence and approval.

## 2. Database concurrency

Apply migrations twice to an empty MySQL 8.0 database, run the migration verifier,
then set `M2_INTEGRATION_DB`, `M3_INTEGRATION_DB`, `M4_INTEGRATION_DB`,
`M5_INTEGRATION_DB` and `M7_INTEGRATION_DB` for their corresponding integration
tests. The M7 race must produce exactly one order and decrement the final inventory
exactly once.

## 3. Bounded engineering load

```bash
M7_LOAD_URL=https://candidate.example.vn/health \
M7_LOAD_REQUESTS=400 M7_LOAD_CONCURRENCY=40 \
M7_LOAD_MAX_P95_MS=500 M7_LOAD_MAX_ERROR_RATE=0 \
M7_LOAD_MIN_RPS=20 node backend/scripts/m7-load.js
```

This is a regression smoke only. Never publish it as R1 capacity. The commercial
test uses authenticated checkout and check-in traffic, the approved peak forecast,
two 2x-forecast runs and the target network/database/Redis topology.

## 4. Redis readiness interruption

1. Confirm `/live` and `/ready` are HTTP 200.
2. Stop only the candidate Redis instance.
3. Confirm `/live` remains 200.
4. Confirm `/ready` returns HTTP 503 with `dependency_timeout` or
   `dependency_unavailable` within `READINESS_TIMEOUT_MS` plus network overhead.
5. Restart Redis and confirm `/ready` returns 200 without restarting the API.

Capture timestamps, response bodies and container/provider events. The CI Docker
test proves only local interruption; managed Redis failover remains an external
gate.

## 5. Security review boundary

- Re-run webhook replay, JWT issuer/audience/algorithm, waiting-room admission,
  event-scoped discharge, CSV injection and credential non-disclosure tests.
- Confirm dependency audit has no high/critical issue. Moderate issues require a
  written disposition; they must not be silently ignored.
- Run the independent IDOR/auth/webhook/QR/PII review against the release
  candidate. Repository tests do not replace this review.

## 6. Commercial decision

Compare the evidence package with `docs/M7_EXTERNAL_GATES.md`. Any `NOT_RUN` or
`OPEN` item is an automatic `NO-GO` for real money, mainnet and unattended gates.
After every external row is `PASS`, hold the M8 R0 Go/No-Go rehearsal and record
the approver, release digest, rollback owner and stop-the-line thresholds.
