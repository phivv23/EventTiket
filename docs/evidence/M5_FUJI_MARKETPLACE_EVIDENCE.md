# M5 Fuji marketplace evidence — 25/08/2026

## Immutable release

- Network: Avalanche Fuji C-Chain (`43113`)
- Release ID: `1877a49933f8ed409329e26b267a2b2e10c8d5374b4fb21b9884fec40045c885`
- Manifest: `contracts/deployments/fuji-1877a49933f8ed409329e26b267a2b2e10c8d5374b4fb21b9884fec40045c885.json`
- Deployer/relayer: `0xda557d10106eb2CD5B8F8CE81af46C2cb97a44ab`

| Contract | Address |
| --- | --- |
| TicketRight | `0x382f3AA0c9FC6d50218Ae74813Ab54eF238b131A` |
| TicketMarketplace | `0xefE9e91b8382995694a2D6C22d0d2132Acd666a3` |
| TicketRegistry | `0x6b20d515105E7431d53c4782dDE23019Ddcb33CF` |

`readiness:fuji` verified release digest, chain ID, three runtime bytecodes and all
declared roles. `MARKETPLACE_ROLE` belongs to TicketMarketplace; the relayer does
not receive arbitrary marketplace escrow transfer authority on TicketRight.

## Live canary

Canary `M5-FUJI-20260825-01` completed with two confirmations per transaction:

| Step | Result | Transaction |
| --- | --- | --- |
| Mint RTB | token 1 | [Fuji explorer](https://testnet.snowtrace.io/tx/0x07cdb4b59599dfd8ab8774374ff14c0c453a205811b4afd715fdfdbac5ff54d6) |
| Convert RTT | token 2 | [Fuji explorer](https://testnet.snowtrace.io/tx/0xd060325e61f6367439b09ce411f3ce721958e77f724196bab888154aced80f7b) |
| Operator escrow list | chain listing 1 | [Fuji explorer](https://testnet.snowtrace.io/tx/0xf76e94bd2bddcdb35c8556477395fc75cd74075bd629e51b9818e6ddca6cccf2) |
| Operator sale | buyer owns RTT | [Fuji explorer](https://testnet.snowtrace.io/tx/0x6bb8043299df5bc312e92f5689c742223f54d0e67c85578d609216f900ca04c9) |

Final buyer: `0x6b81F744D9D21425950132e1984a844d043eE1d5`.

## Automated acceptance

- Contract suite: 21 pass, including marketplace-only escrow role, price cap,
  one-time settlement and access control.
- M5 MySQL/Redis integration: pass for on-chain listing finalization, two buyers,
  duplicate webhook, rejected mismatch evidence, balanced escrow/settlement,
  chain failure, refund, payout, cancellation, expiry and used/converted ticket
  rejection.
- Migration 011: apply twice without replay; verifier sees 11 migrations and 25
  required M1–M5 tables.
- Backend suite: 115 tests, 110 pass and 5 database suites skipped in the unit
  invocation; the M5 database suite passes separately against MySQL and Redis.
- Frontend production build: pass, 1,628 modules.
- Docker smoke: production compose validates; migration 001–011, MySQL, Redis,
  backend API and frontend all start healthy in isolated containers.

## Gate decision

M5 engineering and Fuji ABI canary are **PASS**. Real PayOS sandbox checkout and
refund on a provider account, seller KYC/tax approval, managed signer, independent
audit of the new ABI and M4/M6/M7 gates are **NOT RUN/OPEN**. Therefore this
release permits M6 development and controlled test data only; it does not permit
mainnet or real-money commercial operation.
