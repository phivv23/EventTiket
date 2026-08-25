# M8 rehearsal and controlled soft-launch specification

## Release boundary

M8 converts the M1–M7 engineering baseline into an explicitly controlled launch.
Repository automation can enforce scope, feature flags and stop-the-line rules,
but it cannot claim that a PayOS merchant, Fuji deployment, physical gate, managed
provider or on-call team was rehearsed.

No M8 stage authorizes mainnet by itself. Real money remains blocked until every
external Go/No-Go gate has signed evidence.

## Launch stages

| Stage | Purpose | Payment | Resale | Offline check-in | Event scope |
| --- | --- | --- | --- | --- | --- |
| R0 | End-to-end rehearsal | Sandbox only | Disabled | Disabled | Explicit allowlist |
| R1 | One-event soft launch | Approved live merchant | Disabled | Disabled | Explicit allowlist |
| R2 | Controlled expansion | Approved live merchant | Explicit opt-in | Explicit opt-in | Explicit allowlist |

`LAUNCH_STAGE` and `PILOT_EVENT_IDS` are mandatory in pilot/production. A secure
runtime refuses to start when R0 selects live payment, when R0/R1 enables resale
or offline check-in, or when the event allowlist is empty.

## Runtime invariants

1. Purchase, gate and resale mutations are rejected outside the approved event
   allowlist. Public discovery may remain readable.
2. R0/R1 cannot create, buy or pay for resale orders and cannot issue or sync
   offline catalogs, even if an event-level database policy is accidentally on.
3. R2 still requires independent `ENABLE_RESALE` and
   `ENABLE_OFFLINE_CHECKIN` opt-ins; stage promotion alone enables nothing.
4. Launch decisions fail closed. Missing, stale, malformed or incomplete evidence
   always returns `NO_GO`.
5. Stop-the-line activates for duplicate payment/mint/check-in, ledger imbalance,
   restore failure, payment mismatch, open blockchain circuit, readiness failure
   or a critical operational issue.
6. A launch manifest names the release, approved events, stage, incident commander,
   rollback owner, support owner, approver and evidence revision.

## R0 rehearsal

- Verify account -> queue -> seat lock -> PayOS sandbox -> RTB mint -> RTT convert
  -> attendee assignment -> online QR -> refund/resale compensation.
- Interrupt Redis, RPC and gate network separately; crash the worker after
  broadcast; restore MySQL; roll the application image backward and forward.
- Reconcile PayOS, order, immutable ledger, outbox and chain to zero unexplained
  mismatch.
- Run two scanners against the same ticket and retain the conflict evidence.
- Record Go/No-Go attendees, timestamp, release digest and every open exception.

## R1 stop-the-line

R1 starts with one approved event and a documented quota. Resale and offline
check-in remain disabled. Support and on-call must be present for sale and gate
windows. Any stop reason freezes new purchase/resale/offline mutations while
read-only status, reconciliation and recovery remain available.

## R2 promotion

R2 requires two consecutive clean payout/reconciliation cycles before resale and
a physical rehearsal on the exact scanner/gate inventory before offline check-in.
Increase only one dimension per promotion: events, checkout capacity or gate
capacity. Each promotion has its own rollback threshold and approval.
