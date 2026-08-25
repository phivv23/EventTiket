# M6 production infrastructure and observability runbook

## Deployment contract

M6 uses managed MySQL/Redis and Kubernetes. `docker-compose.prod.yml` remains the
isolated pilot/smoke stack. Do not run its single-node MySQL/Redis as commercial
HA infrastructure.

Before rendering a candidate, obtain immutable registry digests from the signed
build provenance. Tags, including semantic-version tags, are not accepted.

~~~bash
export BACKEND_IMAGE='ghcr.io/phivv23/vietticket-backend@sha256:<64-hex>'
export FRONTEND_IMAGE='ghcr.io/phivv23/vietticket-frontend@sha256:<64-hex>'
export RELEASE_ID='m6-yyyymmdd-nn'
export RELEASE_SLOT='green'
export PRODUCTION_HOST='tickets.example.vn'
export TLS_SECRET_NAME='vietticket-production-tls'
node deploy/kubernetes/render.js > /tmp/vietticket-candidate.yaml
~~~

The renderer fails on mutable images, invalid slots or unsafe resource labels.
It creates a preview route only. The stable `backend` and frontend Services are
kept in `deploy/kubernetes/traffic-service.yaml` and are never applied as part of
candidate creation.

## Managed-service acceptance

Before any production traffic, attach provider evidence for all rows:

| Control | Required evidence |
| --- | --- |
| MySQL HA/PITR | Multi-zone topology, automated backup, binlog/PITR interval ≤5m, encrypted restore report |
| Redis/BullMQ | Failover topology, persistence policy, eviction disabled for queue keys, reconnect rehearsal |
| Network | DB/Redis have no public endpoint; workload identity and firewall/SG evidence |
| Edge | Valid TLS, HSTS, DNS rollback TTL, WAF rate/bot rules and certificate rotation owner |
| Registry | Signed build provenance, vulnerability report and backend/frontend image digests |
| Secrets | Provider secret references, workload identity policy, access audit and rotation receipt |

Absence of one item leaves M6 external gate `OPEN` even when repository CI is
green.

## Secret partition and rotation

The external secret controller must materialize five names without committing
their values:

- `vietticket-api-runtime`: API DB user, Redis, JWT, PII/credential/QR keys,
  PayOS, SMTP, observability, public runtime configuration and the M8 launch
  controls (`LAUNCH_STAGE`, `PILOT_EVENT_IDS`, `PAYOS_ENVIRONMENT`, feature
  opt-ins and `LAUNCH_MUTATIONS_ENABLED`).
- `vietticket-outbox-runtime`: restricted DB/Redis user and non-secret chain
  routing only.
- `vietticket-worker-runtime`: restricted DB/Redis plus managed signer RPC and
  chain release configuration. This is the only signer-capable identity.
- `vietticket-reconcile-runtime`: read/reconciliation DB and Redis permissions.
- `vietticket-migration-runtime`: time-bound DDL identity; revoke after the job.

Project the same non-secret M8 launch controls into outbox, worker and reconcile
runtime secrets so every secure process validates one launch boundary. Start with
`LAUNCH_MUTATIONS_ENABLED=false`; see `docs/M8_REHEARSAL_RUNBOOK.md` before opening
a bounded rehearsal window.

Rotate access/refresh, PayOS, SMTP and observability credentials one family at a
time. Keep the previous version during the overlap window, deploy the candidate,
verify logs/metrics and revoke the old version. PII/credential encryption and QR
keys require versioned decrypt/verify support and a data/key migration plan; never
replace them in place. Record actor, secret version (not value), start/end time,
affected workloads and rollback result in the immutable audit system.

## Blue-green release

1. Confirm backups/PITR and current slot; pause nonessential manual operations.
2. Run the digest-pinned migration Job. Never switch traffic before it succeeds.
3. Apply candidate workloads and wait for `/live` and `/ready` on every API pod.
4. Test the candidate service (`backend-green` or `backend-blue`) directly:
   login, checkout sandbox, duplicate webhook, chain read, QR check-in and metrics.
5. Verify payment mismatch count, outbox age, queue depth, circuit state and ledger
   reconciliation are normal.
6. Patch stable Service selectors to the candidate slot, then observe at least 15
   minutes. Keep the old API slot available and its workers stopped.
7. If application checks fail, patch traffic back. Do not reverse migration 012 or
   any forward-only migration; forward-fix schema/code.

## Alert response

### API SLO burn

Freeze deployments, identify status/route series, compare DB/Redis saturation and
roll traffic back if the candidate caused the burn.

### Latency or saturation

Inspect p95 histogram, active requests, event-loop lag, CPU/memory and managed DB
connections. Scale only after excluding provider latency and lock contention.

### Payment mismatch

Stop fulfillment for the affected order, retain sanitized receipt/hash, compare
PayOS amount/currency/reference and resolve only after ledger reconciliation.

### Queue or outbox backlog

Do not replay manually. Inspect Redis, worker lease, RPC circuit and oldest event;
recovery must keep the same event key, operation key and nonce lifecycle.

### RPC outage

Keep assets `PENDING_CHAIN`, leave the circuit open and route to an approved RPC
only after chain/release verification. Never mark ownership confirmed from DB.

### Relayer low balance

Pause new on-chain work and fund through the approved treasury procedure. Confirm
chain ID and signer address before resuming.

### Gate conflict

Quarantine the ticket, retain both signed scan receipts, contact the gate lead and
resolve through the check-in conflict workflow rather than editing scan rows.

Every critical alert must have a delivery receipt to the named on-call owner and
an escalation test before the commercial gate can close.
