# VietTicket Pilot Hardening Walkthrough

## Delivered
- Fail-fast pilot configuration; mock blockchain, payment and email paths are development-only.
- Rotating/revocable refresh sessions, account-state authorization, scoped rate limits, CORS allowlist and redacted production errors.
- Verified/idempotent payment webhooks and collision-resistant order codes.
- Ed25519 dynamic QR and signed offline catalogs with event/gate/device scope, local replay tracking and idempotent sync receipts.
- Leased/idempotent outbox dispatch, deterministic BullMQ job IDs, dead-letter metadata and pending-chain ownership finalization.
- Seat-lock proof at checkout, household quantity limits, sales windows and resale policy enforcement.
- Split API/outbox/worker processes, graceful shutdown, readiness and Prometheus metrics.
- Pilot policy pages, explicit asynchronous UI states, CI, Docker hardening and operational runbooks.

## Verification evidence (2026-08-21)
- Backend unit/security tests: 33 passed, gồm test 100 webhook trùng chỉ tạo một payment và một outbox event.
- Smart contracts: 11 critical invariant tests passed.
- Frontend: 1,627 modules transformed and production build passed.
- Backend and frontend Docker images built successfully.
- Clean checkout verification passed inside Linux Node 20: clean install, syntax checks, backend/frontend/contract tests and builds.
- MySQL 8.0.39 initialized migrations 001–007; rerunning migrations made no changes and schema verification found all five M1 tables.
- Pilot API/frontend containers became healthy; `/health/deep` reported MySQL, Redis and local EVM healthy.
- Frontend production bundle uses the same-origin `/api` reverse proxy; it no longer calls an unpublished host port 5000.
- Secure runtime smoke: metrics without token returned 401, valid token returned 200, unsigned PayOS webhook returned 400, legacy providers returned `PROVIDER_DISABLED`.
- Auth runtime smoke: attempted role injection remained `CUSTOMER/PENDING_VERIFICATION`, did not return access/refresh tokens and did not mark email verified.
- Production dependency audits have no high/critical finding; two React Router moderate advisories remain and require a planned v7 migration.
- Gitleaks scanned the release tree with no secrets found; documented `replace-with-*` values are narrowly allowlisted only in `.env.example`.

## External acceptance still required
- Supply real Fuji/Amoy deployment addresses and run a confirmed on-chain lifecycle.
- Supply PayOS sandbox and SMTP credentials and execute provider webhook/payment tests.
- Assign real scanner devices/gates and perform multi-device offline conflict tests.
- Exercise backup/restore and rollback in the target pilot environment.
