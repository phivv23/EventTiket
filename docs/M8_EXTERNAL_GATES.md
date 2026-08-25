# M8 external rehearsal and launch gates

Status as of 25/08/2026. Repository tests cannot close these rows.

| Gate | Status | Evidence required |
| --- | --- | --- |
| M7 GitHub Pilot CI on release commit | NOT RUN | Required jobs green on the exact immutable commit |
| PayOS sandbox R0 journey | NOT RUN | Provider receipts, duplicate webhook replay and zero reconciliation mismatch |
| Fuji R0 application journey | NOT RUN | Queue through check-in transaction/evidence bundle on the selected release |
| Physical two-gate rehearsal | NOT RUN | Exact device/gate IDs, online/offline conflict and operator sign-off |
| Redis/RPC/worker incident drill | NOT RUN | Timeline, alerts, no duplicate business operation and recovery sign-off |
| Managed MySQL PITR and rollback | NOT RUN | Target-provider restore and image rollback evidence within approved RPO/RTO |
| Alert and on-call exercise | NOT RUN | All stop-the-line alerts received, acknowledged and escalated |
| R1 authenticated capacity | NOT RUN | Two clean 2x-forecast runs on target topology with approved ceiling |
| Independent pentest and contract review | NOT RUN | No open critical/high finding; moderate findings have signed disposition |
| Legal, privacy, refund, resale and merchant approval | NOT RUN | Named legal/finance approvers and effective customer documents |
| R0 Go/No-Go meeting | NOT RUN | Signed decision naming release, event, owners, exceptions and rollback trigger |

Any `NOT RUN`, `OPEN` or `FAILED` row keeps R1 real-money launch at `NO-GO`.
