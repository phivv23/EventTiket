# M8 repository engineering evidence

Date: 25/08/2026

Branch: `codex/m8-rehearsal-soft-launch`

Commercial decision: `NO_GO`

## Implemented controls

- Secure runtime requires `LAUNCH_STAGE`, an explicit event allowlist, declared
  PayOS environment, separate resale/offline opt-ins and an operator-controlled
  mutation switch.
- R0 rejects live payment configuration; R0/R1 reject resale and offline
  check-in; R2 still requires explicit feature opt-in.
- Purchase, resale and offline check-in paths enforce the launch policy. Online
  gate operation remains available while commercial mutations are stopped.
- Stop-the-line evidence fails closed on missing/stale data, readiness/restore
  failure, duplicate payment/mint/check-in, ledger/payment mismatch, open chain
  circuit and critical operational issues.
- Machine-readable launch evaluation requires named owners, exact event scope,
  fresh operational evidence and every external gate to be `PASS`.
- The checked-in gate inventory contains 4 automated controls and 11 external
  controls. The verifier reports `externalOpen=11` and `commercialDecision=NO_GO`.

## Verification results

| Check | Result |
| --- | --- |
| M8 targeted Node tests | 12 passed, 0 failed |
| M8 gate manifest verifier | 15 gates valid; 11 external open; `NO_GO` |
| Full backend suite | 162 tests; 156 passed, 6 integration tests skipped by default, 0 failed |
| Frontend production build | 1,628 modules transformed; build passed |
| Smart contract compile/tests | compile passed; 21 tests passed |
| Production compose validation | passed with `.env.example` fail-closed defaults |
| Digest-pinned Kubernetes render | passed for an immutable candidate fixture |
| Backend/contracts production audit | 0 vulnerabilities |
| Frontend production audit | exit 0 at high threshold; 2 moderate React Router advisories remain |
| Syntax and diff checks | passed; only Windows LF/CRLF conversion warnings |

The six skipped backend tests are the existing MySQL integration suites executed
by the separate CI service-container job; M8 adds no schema migration. They are
not counted as evidence that the target managed database was exercised.

## Commands retained

~~~text
node --test backend/test/m8-gate-manifest.test.js backend/test/m8-launch-policy.test.js backend/test/m8-stop-the-line.test.js
node backend/scripts/verify-m8-gates.js
npm --prefix backend test
npm --prefix frontend run build
npm --prefix contracts run compile
npm --prefix contracts test
docker compose --env-file .env.example -f docker-compose.prod.yml config --quiet
node deploy/kubernetes/render.js
npm audit --omit=dev --audit-level=high  (backend/frontend/contracts)
git diff --check
~~~

## Evidence not produced by repository verification

No repository command proves a real PayOS sandbox journey, current Fuji
application journey, physical two-gate rehearsal, Redis/RPC/worker incident
exercise, managed PITR/rollback, alert delivery/escalation, authenticated R1
capacity, independent review, legal/merchant approval or signed R0 Go/No-Go.
Those 11 gates remain `NOT_RUN` in `docs/M8_EXTERNAL_GATES.md`.

Do not set `LAUNCH_MUTATIONS_ENABLED=true` outside a bounded R0 rehearsal until
the operator follows `docs/M8_REHEARSAL_RUNBOOK.md` and the evaluator returns a
fresh `GO` for the exact immutable release and event.
