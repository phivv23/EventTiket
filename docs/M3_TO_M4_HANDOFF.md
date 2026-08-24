# M3 to M4 handoff

## Decision

M4 check-in hardening may start. M3 has an immutable Fuji release, verified live
contract identity/roles and an end-to-end backend delivery canary. Mainnet and
real-money release remain blocked by independent contract audit and managed
signer custody rehearsal.

## Inputs M4 must preserve

- Final tickets are registered in `TicketRegistry`; check-in success is not final
  until the durable `MARK_USED` operation reaches the configured chain policy.
- Every chain write requires a stable outbox `event_key`. A retry must reuse that
  key and identical calldata.
- UI/API should expose `PENDING_CHAIN`, `CONFIRMED`, `FAILED` and compensation
  states; it must never present a DB-only update as chain-confirmed.
- M4 scanner/device IDs, scan IDs and catalog revisions must become stable
  idempotency inputs and audit fields, not random values regenerated on retry.
- API/outbox/reconciliation containers must never receive relayer signing
  material. Only the blockchain worker signs.

## M4 implementation order

1. Freeze the QR/catalog/device/receipt canonical serialization and Ed25519 key
   rotation rules.
2. Add scanner provisioning, revocation and staff event/gate assignments with
   immutable audit records.
3. Harden online check-in concurrency: two gates, one success, all rejected scans
   retained with reason and correlation ID.
4. Implement signed scoped offline catalogs and signed monotonic device receipts;
   reject expiry, revision rollback, wrong scope and clock/sequence rollback.
5. Add conflict queue and operator workflow; never auto-overwrite a successful
   scan from another gate.
6. Run real-device loss-of-network/restart/wrong-clock/revoke/two-gate rehearsal.

## M4 exit gate

- Online and offline tamper/replay tests cannot create a second success.
- Two concurrent gates yield exactly one accepted scan.
- Device/catalog scope, expiry, revision and signature are enforced server-side.
- Offline storage/catalog/logs contain no CCCD or unnecessary PII.
- Device tests cover restart, lost network, wrong clock, revoke and delayed sync.
- Operational conflict metrics, alert and runbook are available.

## External work continuing in parallel

- Commission independent contract audit and close every critical/high finding.
- Move pilot relayer from local encrypted secret injection to a managed signer;
  rehearse rotation and recovery.
- Obtain green protected-branch CI evidence and retain the Fuji release/canary
  artifact with the release.
