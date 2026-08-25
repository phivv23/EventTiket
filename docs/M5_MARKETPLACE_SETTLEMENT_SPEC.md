# M5 marketplace settlement specification

## Release boundary

M5 closes the engineering path for a sandbox resale: reserve a listing, collect a
verified PayOS payment into escrow, transfer the RTT on-chain, settle the fee and
royalty, then make the seller payout eligible. It does not authorize production
money, mainnet, automatic bank disbursement, tax/KYC approval or removal of the
remaining M3/M4 physical rehearsals.

## Invariants

1. A listing row is locked when reserving; only one active resale order may be
   attached to it. Repeating the same idempotency key returns that order.
2. Event resale policy is a mandatory feature flag. Used, assigned, quarantined,
   unconfirmed or non-owned RTTs cannot be listed.
3. Gross price, price cap, platform fee, organizer royalty and seller net are
   snapshotted when the resale order is created and never recalculated later.
4. PayOS webhook processing verifies provider signature upstream, provider order
   code, amount, currency, success state and transaction reference. A reference is
   globally unique within resale payments and a duplicate webhook is idempotent.
   A verified but mismatched webhook is retained as a sanitized `REJECTED` receipt
   and opens an operational issue; the raw payload is never written to that issue.
5. A successful payment posts `PAYOS_CLEARING -> RESALE_ESCROW_LIABILITY`. No
   seller payable exists yet.
6. Payment moves the order to `PENDING_CHAIN`; Web2 ownership changes only after a
   confirmed, chain-guarded `EXECUTE_OPERATOR_SALE` receipt.
7. Chain confirmation posts escrow settlement into platform fee, organizer royalty
   and seller payable. Only a `SETTLED` order can have an approved seller payout.
8. A terminal chain failure moves the order to compensation/refund pending. A
   confirmed refund reverses escrow and restores the listing to active once.
9. Reservation expiry restores the listing and RTT once. Paid orders never expire
   through the reservation cleanup path.
10. Refund and payout completion require an admin actor, an idempotency key and a
    unique external provider reference. Every money journal must balance exactly.

## State model

`PAYMENT_PENDING -> PAID -> PENDING_CHAIN -> SETTLED`

Compensation: `PENDING_CHAIN -> COMPENSATING -> REFUND_PENDING -> REFUNDED`.
An unpaid order may become `EXPIRED` or `CANCELLED`; terminal states cannot return
to payment or chain processing.

Payout has a separate state (`BLOCKED -> ELIGIBLE -> APPROVED -> PAID|FAILED`) so
settlement history is not lost when operations handle disbursement.

## Operational defaults

- Reservation TTL: 15 minutes.
- Provider: PayOS sandbox only in pilot.
- Refund and seller payout: provider execution is manual for M5; admin records the
  unique provider reference after verification.
- Currency: VND.
- Feature flag: `event_resale_policies.resale_enabled`.

Any move to real money requires KYC/tax/legal acceptance, provider payout API
integration, M6 production infrastructure and M7 security/capacity acceptance.

## ABI decision

The pre-M5 contract required the seller EOA to submit `listAsset`, while the app
uses custodial wallets and never submitted that transaction; it also passed a
Web2 UUID into a `uint256` sale function. This made the invariant impossible.
M5 therefore adds `operatorListAsset`, a TicketRight `MARKETPLACE_ROLE` limited to
the Marketplace contract, and a persisted numeric `chain_listing_id`. The new ABI
was redeployed and verified on Fuji as immutable release `1877a499...45c885`.
