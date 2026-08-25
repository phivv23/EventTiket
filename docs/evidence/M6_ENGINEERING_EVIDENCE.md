# M6 engineering evidence — 25/08/2026

This record covers repository engineering gates only. It is not evidence that a
managed production provider, public domain, WAF, secret manager or on-call route
has been provisioned. Those controls remain in `docs/M6_EXTERNAL_GATES.md`.

## Automated gates

- Backend: 134 tests, 129 passed, 5 explicitly skipped DB suites, 0 failed.
- Smart contracts: 21 passed, 0 failed.
- Frontend: production build passed with 1,628 transformed modules.
- Dependency gate: backend has 0 vulnerabilities; frontend has no high/critical
  finding. Two moderate React Router advisories require a planned breaking major
  upgrade and are not hidden by this evidence.
- Images: digest-pinned base images built successfully for backend and frontend.
- Kubernetes: renderer produced 308 lines, six deployments, immutable application
  image digests and no unresolved template token.

## Production-compose smoke

The isolated stack applied and verified all 12 migrations and 25 required M1–M6
tables. MySQL and Redis became healthy. The API returned HTTP 200 from `/live` and
`/ready`; the protected metrics endpoint exported HTTP, outbox and payment gauges.
The frontend returned HTTP 200 through its non-root Nginx listener.
Both HTML and hashed assets retained HSTS; HTML used no-store caching while hashed
assets used a one-year immutable cache policy.

Runtime inspection confirmed:

| Workload | User | Root FS | Memory | CPU | PID limit |
| --- | --- | --- | ---: | ---: | ---: |
| backend-api | `node` | read-only | 768 MiB | 1 CPU | 200 |
| frontend | `nginx` | read-only | 256 MiB | 0.5 CPU | 100 |

## Restore rehearsal

`database/scripts/restoreDrill.js` created two disposable MySQL 8.0.39 containers,
applied the schema to the source, kept the dump in memory, restored into the target
and removed every container, volume and network afterward.

| Result | Observed | Gate |
| --- | ---: | ---: |
| Migration history | 12 | 12 |
| Sentinel rows | 1 | 1 |
| Immutable audit triggers | 2 | 2 |
| RTO | 23 seconds | <= 3,600 seconds |
| Snapshot lag | 24 seconds | <= 300 seconds |
| Plaintext backup persisted | false | false |

## Forward-migration rollback rehearsal

An isolated stack applied migration 012, started the M6 API and passed `/ready`.
Traffic candidate compatibility was then represented by replacing only the API
with the previously built M5 image. M5 passed its `/health` check against schema
012. The API was replaced with M6 again and `/ready` passed.

The first rehearsal exposed that the legacy image still wrote file logs while the
M6 root filesystem was read-only. The runtime log volume is now owned by UID/GID
1000 with a bounded size, and Kubernetes mounts an equivalent bounded `emptyDir`.
A regression test enforces this rollback compatibility.

## Decision

M6 repository engineering gates are `PASS`. Commercial production remains
`BLOCKED` by every `NOT RUN` provider gate and by M7 quality/security/capacity.
