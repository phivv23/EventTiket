# M4 check-in security specification

## Security invariants

1. QR, catalog and device receipt use deterministic canonical JSON and Ed25519.
2. A QR is scoped to its event and an explicit gate allow-list (`*` is allowed).
3. Staff must be active and assigned to the exact event, gate and scanner device.
4. Every online/offline attempt has a unique `scanId` and correlation ID. Invalid,
   expired, replayed and conflicting scans are retained without storing raw QR or PII.
5. Ticket row locking allows at most one successful check-in across concurrent gates.
6. A scanner has its own Ed25519 keypair. The server stores only its public key and
   revocation/sequence state; a revoked scanner cannot download or sync a catalog.
7. A signed catalog is bound to event, gate, device, revision, issue time and expiry.
   The server persists its digest and requires the exact signed envelope at sync.
8. An offline receipt signs `scanId`, device/event/gate/ticket, QR hash, catalog
   revision, sequence and scan time. Sequence must increase and scan time must fall
   inside the catalog window with at most five minutes of future clock skew.
9. The frontend stores device keys, encrypted queue and encrypted local used-set in
   IndexedDB. Unsynced state is never automatically cleared.
10. Offline conflicts create an operational issue and never overwrite the first
    accepted check-in.

## API contract

- `POST /api/checkins/devices/provision` — admin/owning organizer provisions a
  public key and assigns staff/event/gate.
- `POST /api/checkins/devices/:deviceId/revoke` — revoke device and assignments.
- `GET /api/checkins/assignments` — current staff scanner assignments.
- `GET /api/checkins/events/:eventId/offline-catalog?gateId=&deviceId=` — returns
  signed catalog and persists its digest.
- `POST /api/checkins/verify` — requires `scanId`, `deviceId`, `gateId`, signed QR.
- `POST /api/checkins/sync-offline` — requires the full signed catalog and signed
  receipt per scan; response is idempotent per `scanId` and includes conflict codes.

Legacy unsigned offline payloads are rejected. Development may generate the server
QR keypair in memory; pilot/production must load configured server keys.

## Acceptance evidence

- Unit: canonical serialization, catalog/receipt tamper, scope, time and sequence.
- MySQL integration: provision/revoke, idempotent receipt and two-gate concurrency.
- Runtime: API health, signed catalog download and rejected unsigned sync.
- Device-only checks (camera permissions, browser restart, battery loss and clock
  manipulation) remain a physical rehearsal gate and cannot be marked PASS by CI.
