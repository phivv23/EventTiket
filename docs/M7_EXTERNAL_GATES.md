# M7 external acceptance gates

Status as of 25/08/2026. A repository test cannot close a target-environment gate.

| Gate | Status | Evidence required |
| --- | --- | --- |
| PayOS sandbox full journey and reconciliation | NOT RUN | Real merchant sandbox receipt, duplicate webhook replay and zero ledger mismatch |
| Fuji end-to-end app journey | NOT RUN | Account -> queue -> checkout -> mint -> convert -> assign -> QR -> check-in transaction record |
| Physical two-gate online/offline rehearsal | NOT RUN | Device IDs, signed catalog revision, conflict result and operator sign-off |
| Managed MySQL failover/PITR | NOT RUN | Provider failover and point-in-time restore evidence |
| Managed Redis/BullMQ failover | NOT RUN | Queue recovery with no lost/duplicate business operation |
| Target alert delivery | NOT RUN | Payment, queue, RPC and gate alerts received and escalated |
| Authenticated checkout/check-in load at 2x R1 | NOT RUN | Two reports with approved forecast, p95/p99, error rate and saturation ceiling |
| Independent application security test | NOT RUN | IDOR/auth/webhook/QR/PII report with no open high/critical issue |
| React Router moderate advisory disposition | OPEN | Upgrade validation or signed risk acceptance for client-only non-SSR use |
| Local security/concurrency/chaos engineering | PASS | `docs/evidence/M7_ENGINEERING_EVIDENCE.md` and Pilot CI |

Any `NOT RUN` or `OPEN` row keeps commercial money, mainnet and unattended events
at `NO-GO`.
