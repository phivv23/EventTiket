# M7 engineering evidence — 25/08/2026

This evidence covers the repository and an isolated local production stack. It
does not close PayOS, Fuji, physical-device, managed-provider, target-load or
independent-security gates.

## Automated regression

- Backend: 150 tests, 144 passed, 6 DB-gated tests skipped in the default suite,
  0 failed. All six skipped database scenarios were then enabled against an
  isolated MySQL/Redis environment and passed.
- M7-specific unit/security/capacity/manifest regression: 15 passed, 0 failed.
- Smart contracts: 21 passed, including access control, replay, unique ownership,
  conversion, resale-cap boundaries and operation-key invariants.
- Frontend: production build passed with 1,628 transformed modules.
- Production dependency audit: backend and contracts have zero findings;
  frontend has zero high/critical and two moderate React Router findings. Their
  disposition remains `OPEN` because the fixed line requires a breaking v7.18+
  upgrade and regression validation.

## Security hardening

- Access tokens now contain only user ID and token type; access and refresh tokens
  pin HS256, issuer and audience. Authorization reloads active status and role
  from the database.
- General-sale checkout verifies the Redis admission pass on the API. Organizer
  waiting-room discharge is scoped to the owned event; admin retains explicit
  override.
- PayOS client factories and organizer responses no longer return decrypted
  credentials. Blank credential fields preserve encrypted values, while rotation
  requires the full credential triplet.
- Attendee CSV masks identity values and neutralizes spreadsheet formula prefixes.
  Payment-setting logs exclude account number and credential material.
- Readiness dependency calls have a 1,500 ms default deadline and fail closed
  without returning internal connection errors.

## MySQL/Redis integration

An empty MySQL 8.0.39 instance applied all 12 migrations twice and the verifier
confirmed 25 required M1–M6 tables. Enabled integration results:

| Scenario | Result |
| --- | --- |
| M2 payment/replay/mismatch/ledger/refund | PASS |
| M3 concurrent claims/nonce recovery | PASS (2 tests) |
| M4 two-gate online/offline replay | PASS |
| M5 escrow/settlement/compensation/payout | PASS |
| M7 two buyers racing for final inventory | PASS; one order, inventory zero |

## Production image, load and interruption

Digest-pinned backend and frontend images built successfully. An isolated
production Compose stack brought MySQL, Redis, migration, API and frontend to
healthy state. The bounded HTTP smoke produced:

| Metric | Observed | Local gate |
| --- | ---: | ---: |
| Requests / concurrency | 400 / 40 | bounded |
| Errors | 0 | 0 |
| p50 | 25.394 ms | recorded |
| p95 | 302.795 ms | <= 500 ms |
| p99 | 603.222 ms | recorded |
| Throughput | 576.466 req/s | >= 20 req/s |

With Redis stopped, `/live` stayed HTTP 200 and `/ready` returned HTTP 503 with
`dependency_timeout`. After Redis restarted and became healthy, `/ready` returned
HTTP 200 without an API restart.

The isolated restore drill passed with 12 migrations, one sentinel, two immutable
audit triggers, 20-second RTO, 20-second snapshot lag and no plaintext backup
persisted. All disposable M7 containers, volumes and networks were removed.

## Decision

M7 repository engineering is `PASS`. Commercial operation is `NO-GO` while any
row in `docs/M7_EXTERNAL_GATES.md` is `NOT_RUN` or `OPEN`.
