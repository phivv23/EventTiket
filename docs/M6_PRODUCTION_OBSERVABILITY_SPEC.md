# M6 production infrastructure and observability specification

## Release boundary

M6 turns the M1–M5 application into a deployable production workload contract.
It does not claim that a cloud database, WAF, certificate, secret manager or
on-call integration exists until provider evidence is attached to the release.

The supported production shape is Kubernetes with independently scalable API,
outbox, blockchain worker and reconciliation workloads. MySQL and Redis must be
managed services reachable only through private networking. The repository
compose stack remains a pilot/smoke environment, not the commercial HA design.

## Runtime invariants

1. Every deployed application image is referenced by immutable SHA-256 digest.
2. The migration job completes before a new API slot receives traffic. Database
   migrations are forward-only and the previous application slot stays available
   until readiness, smoke and reconciliation checks pass.
3. API, poller, worker and reconciliation use separate identities. Only the
   worker may access the managed signer; only the migration job may hold DDL
   privileges.
4. Containers run as non-root, without privilege escalation, with a read-only
   root filesystem, dropped Linux capabilities and explicit requests/limits.
5. `/live` proves only process liveness. `/ready` checks mandatory dependencies
   and schema version without leaking connection details. Deep health and metrics
   remain protected by the observability token.
6. Requests carry a validated correlation ID and W3C trace context. HTTP logs are
   structured JSON and redact authentication, cookie, payment credential, token,
   attendee identity and private-key fields.
7. Prometheus exposes request rate/error/latency, active requests, event-loop lag,
   process saturation, queue depth, outbox age/dead letters, payment mismatch,
   relayer balance and gate/resale conflict indicators.
8. Security and money audit rows are append-only at database level. Retention or
   export never updates or deletes the source audit record.

## Initial SLO contract

- API availability: 99.9% per calendar month.
- Checkout API p95: under 500 ms, excluding provider time.
- Online check-in p95: under 300 ms on the target venue network.
- Verified webhook: processed or placed in durable retry within 60 seconds.
- MySQL RPO: at most 5 minutes; restore RTO: at most 60 minutes.

SLOs are release gates, not marketing claims. A managed-service configuration,
restore report and alert delivery receipt are required to mark them achieved.

## Required external evidence

- Managed MySQL topology, multi-zone/failover, PITR window and restore drill.
- Managed Redis persistence/failover policy suitable for BullMQ.
- Private network rules and denied public DB/Redis access.
- TLS certificate, HSTS, DNS rotation and WAF/CDN rules.
- Secret-manager identities, access policy and rotation rehearsal.
- On-call delivery receipts for critical payment, queue, RPC and gate alerts.
