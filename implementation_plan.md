# VietTicket Pilot Implementation Plan

## Milestone 1 — Security and configuration
- Add fail-fast `APP_MODE` configuration and prohibit mock payment/blockchain behavior outside development.
- Rotate and persist refresh sessions, add logout, account-state checks, CORS allowlist and endpoint-specific limits.
- Verify payment webhooks against raw bodies and enforce transaction/idempotency uniqueness.

## Milestone 2 — Access credentials
- Replace shared-secret QR signatures with asymmetric signatures and versioned public keys.
- Sign event/gate-scoped offline catalogs and make offline scan synchronization device- and scan-idempotent.
- Enforce staff-to-event/gate assignments and record rejected scans.

## Milestone 3 — Delivery guarantees
- Claim outbox rows with leases and row locks, use outbox IDs as BullMQ job IDs and recover stale work.
- Add explicit pending/confirmed/failed states and remove default token IDs.
- Add idempotent migrations for pilot tables, constraints and indexes.

## Milestone 4 — Operations and UX
- Split API, poller and worker processes; add readiness, graceful shutdown, Prometheus metrics and correlation IDs.
- Add CI, runbooks, policy pages and explicit pending/failure UI states.

## Verification
- Backend unit/integration tests: `npm test --prefix backend`.
- Contract invariants: `npm test --prefix contracts`.
- Frontend production build: `npm run build --prefix frontend`.
- Syntax and container validation, then live `/health`, `/ready` and `/metrics` probes with dependencies running.
