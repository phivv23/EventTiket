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

## Verification evidence (2026-08-20)
- Backend unit tests: 4 passed.
- Smart contracts: 11 critical invariant tests passed.
- Frontend: 1,626 modules transformed and production build passed.
- Backend and frontend Docker images built successfully.
- MySQL 8.0.39 initialized migrations 001–006 and became healthy; Redis 7.2.5 became healthy.
- Pilot API container connected to MySQL/Redis; `/health`, `/ready`, `/metrics` and QR public-key endpoint returned successfully.
- Auth runtime smoke: attempted role injection remained `CUSTOMER`; refresh token rotated; reused token returned 401; logout returned 204.
- Outbox and worker entrypoints connected to Redis and shut down cleanly.
- `npm audit --omit=dev --audit-level=high` exited 0; two React Router moderate advisories remain and require a planned v7 migration.

## External acceptance still required
- Supply real Fuji/Amoy deployment addresses and run a confirmed on-chain lifecycle.
- Supply PayOS sandbox and SMTP credentials and execute provider webhook/payment tests.
- Assign real scanner devices/gates and perform multi-device offline conflict tests.
- Exercise backup/restore and rollback in the target pilot environment.
