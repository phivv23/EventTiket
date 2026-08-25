# M5 Marketplace, Escrow and Seller Payout Runbook

## Scope and release identity

M5 supports a controlled sandbox resale on Avalanche Fuji. The active M5 contract
release is `1877a49933f8ed409329e26b267a2b2e10c8d5374b4fb21b9884fec40045c885`.
It replaces the M3-only Fuji ABI because backend-driven custodial listing could not
be executed safely by the previous Marketplace ABI.

Deployment order is mandatory:

1. Deploy the new TicketRight, TicketMarketplace and TicketRegistry release.
2. Grant `MARKETPLACE_ROLE` on TicketRight only to TicketMarketplace.
3. Grant the relayer only the roles declared in the immutable manifest.
4. Run `readiness:fuji` and verify release ID, bytecode, chain and roles.
5. Apply migration `011_m5_marketplace_settlement.sql` through the migration job.
6. Update worker contract addresses and manifest/release variables as one release.
7. Restart worker, outbox, reconciliation and API; check readiness and M5 metrics.
8. Enable `event_resale_policies.resale_enabled` for one sandbox event only.

Never mix old and new contract addresses or reuse an old release ID.

## State and money controls

- Listing: `PENDING_CHAIN/LISTING -> ACTIVE -> PENDING_PAYMENT ->
  PENDING_CHAIN/SALE -> SOLD`.
- Resale order: `PAYMENT_PENDING -> PAID -> PENDING_CHAIN -> SETTLED`.
- Compensation: `PENDING_CHAIN -> COMPENSATING -> REFUND_PENDING -> REFUNDED`.
- Payout: `BLOCKED -> ELIGIBLE -> APPROVED -> PAID`.
- PayOS success first posts clearing to resale escrow. Settlement posts platform
  fee, organizer royalty and seller payable only after confirmed chain ownership.
- Refund reverses escrow. Seller payout reduces seller payable. Every journal is
  immutable, idempotent and must have equal debit and credit totals.

## Routine operations

### Payment received but chain is pending

1. Inspect `resale_orders`, the matching outbox event and blockchain operation.
2. Do not pay the seller and do not manually change RTT ownership.
3. Check `vietticket_resale_escrow_pending`, outbox age, RPC health and relayer
   balance. Let durable replacement/recovery use the same event key and nonce.
4. If the worker dead-letters the sale, it moves to refund pending and opens an
   operational issue.

### PayOS payment mismatch

1. Keep the resale order in `PAYMENT_PENDING`; do not manually mark it paid.
2. Match the `REJECTED` webhook receipt and `RESALE_PAYMENT_MISMATCH` issue by
   transaction ID and provider order code.
3. Compare the provider dashboard amount, VND currency and final paid state with
   the immutable order snapshot. Never paste raw webhook payloads into logs.
4. Resolve the issue only after the provider transaction is refunded, corrected
   through a new unique transaction, or confirmed not to have captured funds.

### Complete a refund

1. Verify the exact PayOS transaction, gross VND amount and buyer.
2. Execute/confirm the provider refund outside the app during M5 pilot.
3. In the admin operations queue enter the unique provider reference and reason.
4. Confirm the order becomes `REFUNDED`, payment `REFUNDED`, listing `ACTIVE` and
   RTT `LISTED`; verify the escrow reversal journal.
5. Reusing the same idempotency key with another provider reference must fail.

### Complete a seller payout

1. Require resale order `SETTLED` and payout `ELIGIBLE`.
2. Review seller identity, bank beneficiary, tax/KYC hold and dispute status.
3. Approve payout in the admin queue. Approval does not post a paid journal.
4. After the bank transfer is verified, record its unique provider reference and
   proof. Confirm payout/order are `PAID` and seller payable is reduced once.

### Cancel or expire

- Seller cancellation is finalized in Web2 only after on-chain cancellation is
  confirmed. Failure restores the active listing.
- An unpaid 15-minute reservation expires idempotently and releases the listing;
  paid orders never use this cleanup path.

## Alerts and rollback

Alert on non-zero or growing:

- `vietticket_resale_escrow_pending`
- `vietticket_resale_refunds_pending`
- `vietticket_resale_payouts_pending`
- `RESALE_PAYMENT_MISMATCH`, `RESALE_CHAIN_TIMEOUT`,
  `RESALE_REFUND_PENDING`, `RESALE_PAYOUT_PENDING`

To stop M5, set `resale_enabled = 0` for all events. Do not roll back migration
011 or a confirmed chain transfer. Keep API read/status endpoints available,
drain existing escrow into settlement or verified refunds, and forward-fix code.

## Commercial blockers

M5 does not authorize real money. Before commercial activation complete PayOS
sandbox device rehearsal, seller KYC/tax/legal approval, automated/controlled
payout provider integration, managed signer rehearsal, independent audit of this
new ABI, M4 physical gate rehearsal, and M6/M7 production/security gates.
