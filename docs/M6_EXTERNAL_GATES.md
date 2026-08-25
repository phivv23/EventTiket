# M6 external gate register

Status as of 25/08/2026. `PASS` requires evidence from the target production
provider; repository configuration alone is not evidence of a live control.

| Gate | Status | Evidence needed |
| --- | --- | --- |
| Managed MySQL HA and PITR ≤5m | NOT RUN | Provider topology, backup policy and point-in-time restore |
| Managed Redis failover/persistence | NOT RUN | Provider configuration and BullMQ failover rehearsal |
| Private DB/Redis network | NOT RUN | Network diagram, denied public test and firewall rules |
| TLS, HSTS, DNS and WAF/CDN | NOT RUN | Domain/certificate and WAF rule export |
| External secret manager and workload identity | NOT RUN | IAM policy, access log and rotation rehearsal |
| Managed RPC signer/KMS | NOT RUN | Custody rehearsal and independent signer audit |
| Alert delivery and escalation | NOT RUN | Receipts for payment, queue, RPC and gate scenarios |
| Local isolated restore implementation | PASS | 12 migrations, 2 audit triggers, RTO 23s, snapshot lag 24s; `docs/evidence/M6_ENGINEERING_EVIDENCE.md` |
| Forward-migration image rollback | PASS | M6 ready -> M5 healthy on schema 012 -> M6 ready; `docs/evidence/M6_ENGINEERING_EVIDENCE.md` |
| Digest-pinned blue-green deployment contract | PASS | Renderer tests and Kubernetes candidate/traffic separation |

M6 engineering may be complete while these provider gates remain open. Production
money and mainnet remain prohibited until all external rows pass and M7 succeeds.
