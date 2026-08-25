# M8 rehearsal and controlled soft-launch runbook

## Safety boundary

M8 starts closed. `LAUNCH_MUTATIONS_ENABLED=false` is the normal deployed state
before and after a rehearsal window. Repository tests, a successful deployment or
an empty alert dashboard never authorize real money. A named approver may open an
R0 window only after the decision tool returns `GO` for the exact release and
event. Any `NO_GO` result or exit code 2 keeps the switch closed.

The six launch controls must be projected into every API/outbox/worker/reconcile
runtime secret:

- `LAUNCH_STAGE=R0|R1|R2`
- `PILOT_EVENT_IDS=<comma-separated immutable event IDs>`
- `PAYOS_ENVIRONMENT=sandbox|live`
- `ENABLE_RESALE=false|true`
- `ENABLE_OFFLINE_CHECKIN=false|true`
- `LAUNCH_MUTATIONS_ENABLED=false|true`

R0 requires PayOS sandbox. R0/R1 require resale and offline check-in to remain
false. R2 permits each feature only through its separate opt-in. Kubernetes loads
these values through the role-specific `vietticket-*-runtime` secrets; compose
loads the same contract from the selected env file. Never put secret values in a
manifest or evidence bundle.

## Prepare an R0 evidence bundle

1. Copy `quality/m8-rehearsal-manifest.example.json` into the restricted evidence
   store and replace every placeholder with the immutable release digest, event,
   owners, approver and evidence revision.
2. Copy `quality/m8-operational-snapshot.example.json`, set `collectedAt` to the
   current UTC time and populate values from readiness, Prometheus, reconciliation
   and the most recent managed restore record. Do not hand-enter a zero when the
   source is unavailable; missing evidence must remain a blocker.
3. Update the controlled copy of `quality/m8-launch-gates.json` only from signed
   receipts. Repository automation must not change an external gate to `PASS`.
4. Evaluate the exact files:

~~~bash
node backend/scripts/evaluate-m8-launch.js \
  evidence/m8/rehearsal-manifest.json \
  evidence/m8/operational-snapshot.json \
  <approved-event-id> \
  evidence/m8/launch-gates.json
~~~

Exit code 0 and decision `GO` are both required. Exit code 2 means a controlled
`NO_GO`; exit code 1 means malformed/unreadable evidence. Save stdout, checksums
of all inputs, Git commit, image digests, actor and UTC timestamp.

## R0 execution order

1. Confirm the release CI on the immutable commit and record image/chain release
   digests. Verify the event ID appears in both the signed manifest and
   `PILOT_EVENT_IDS`.
2. Deploy with `LAUNCH_MUTATIONS_ENABLED=false`; verify `/live`, `/ready`, metrics,
   alerts, queue/outbox age and the rollback slot.
3. Confirm PayOS sandbox and Fuji chain ID/address/confirmations. Execute one
   read-only canary and evaluate fresh evidence.
4. The incident commander announces the bounded rehearsal window. The release
   owner changes only `LAUNCH_MUTATIONS_ENABLED=true`, deploys that secret version
   and verifies the intended event accepts checkout while an unlisted event is
   rejected.
5. Run account -> queue -> seat lock -> sandbox payment -> mint -> conversion ->
   assignment -> online check-in. Replay the webhook and QR; neither may duplicate
   a business operation.
6. Run refund/compensation, Redis/RPC/worker interruption, managed restore/image
   rollback and the two-gate conflict rehearsal described by the external gates.
7. Close the window by restoring `LAUNCH_MUTATIONS_ENABLED=false`, then reconcile
   PayOS, order, ledger, outbox, queue and chain. Preserve signed device/provider
   receipts without PII.

## Stop-the-line

Immediately close `LAUNCH_MUTATIONS_ENABLED` when readiness fails, a payment/mint/
check-in duplicates, ledger or payment reconciliation is nonzero, the blockchain
circuit is open, restore evidence is invalid, or a critical operational issue is
declared. Do not delete jobs, edit ledger rows, force chain confirmation or mark a
gate `PASS` to resume. Keep online gate operation and read/reconciliation paths
available while the incident commander decides containment or rollback.

Collect a fresh snapshot after remediation and rerun the evaluator. Reopening
requires a new signed decision; a previous `GO` cannot be reused.

## Promotion rules

- R0 -> R1: all 11 external gates are `PASS`, legal/merchant approval names the
  exact event/release, target capacity passes twice and the Go/No-Go record is
  signed. R1 uses one event, an approved live PayOS merchant and keeps resale/
  offline disabled.
- R1 -> R2: two consecutive payout/reconciliation cycles are clean. Enable resale
  or offline check-in separately and only for rehearsed inventory. Increase one
  dimension per change.

Until these conditions are met, the commercial decision remains `NO_GO` even when
all automated M8 tests pass.
