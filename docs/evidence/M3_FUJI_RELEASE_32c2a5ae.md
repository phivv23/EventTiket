# M3 Fuji release evidence

## Release identity

- Network: Avalanche Fuji C-Chain (`43113`)
- Release ID: `32c2a5ae50243d4ade5365278cecbeb9384a6e570f7b7d1a3c92d8f950689388`
- Deployer/relayer: `0xda557d10106eb2CD5B8F8CE81af46C2cb97a44ab`
- Manifest: `contracts/deployments/fuji-32c2a5ae50243d4ade5365278cecbeb9384a6e570f7b7d1a3c92d8f950689388.json`
- Deployed: 2026-08-25 (Asia/Bangkok)

| Contract | Address | Deployment transaction |
| --- | --- | --- |
| TicketRight | `0x8865f39B87E41D50874c233faA5BbE42F3Eb5264` | [Explorer](https://testnet.snowtrace.io/tx/0x8201c8955b172bd472e692d869c77df9169cac06eb4a85bff03a25c26785ec06) |
| TicketMarketplace | `0xA8f084d40bC35A2d32C5b0bd0C6D3EeD644d5064` | [Explorer](https://testnet.snowtrace.io/tx/0xed1aabd36e8e3bf4af0b8d8c4442d5d8db3802421b8881236f19aa6ef4d08726) |
| TicketRegistry | `0xCB064297e5AAaeD1d141d49c1cdf4c6D3C6B23C2` | [Explorer](https://testnet.snowtrace.io/tx/0x7b424c58472c42f1c9bd7fa0655131b452c9671d488e2af5291f12fad6d30c72) |

`readiness:fuji` verified the manifest digest, chain ID, all three runtime
bytecode hashes, the default admin and every declared role against the live RPC.
The deployer was generated separately from the public Hardhat mnemonic and its
credential file is excluded by `.gitignore`; no private key is included in this
evidence or the release manifest.

## Backend delivery canary

Canary ID: `M3-FUJI-1787601573647`. The worker used the production delivery
path, MySQL operation/attempt ledger and two required confirmations.

| Operation | Result | Transaction |
| --- | --- | --- |
| Mint RTB | token `2` | [Explorer](https://testnet.snowtrace.io/tx/0x29c46f96d4aad7f01f7a4c2b518c2addfb3b916505075ea31f5c19501d01295b) |
| Convert RTB to RTT | token `3` | [Explorer](https://testnet.snowtrace.io/tx/0x437f66048b0e9005b3d3e076e4dc6fd120a452eaa2f3370285888967a6dd0709) |
| Register final ticket | confirmed | [Explorer](https://testnet.snowtrace.io/tx/0x034e603e47f68f05d63d1651e1aaea2b9938cc0b79ebfe63e8b6f884ed1bd8c5) |
| Mark ticket used | confirmed | [Explorer](https://testnet.snowtrace.io/tx/0xa7b361e7d941f50b3bff6a5b562bfeb557dd502227ac556b5b65db98cff6e28b) |

Replaying the four identical event keys returned the same token IDs and
transaction hashes in 3.6 seconds. No second attempt or transaction was created.

## Failure and recovery evidence

The first canary estimate exposed a Fuji RPC edge case: estimating with fee
overrides returned a gas limit above the live block limit. The worker failed
closed before broadcast and did not finalize Web2 state. Gas estimation now runs
without fee overrides, adds a 20% buffer and refuses values above 95% of the
latest block gas limit.

That pre-broadcast failure also exposed a nonce gap. The repository now allocates
the first unreserved nonce at or above the network nonce under a DB row lock and
reclaims a failed operation that has no transaction hash. The original operation
was recovered at nonce `4` and confirmed in
[transaction `0x9b63...13ea6`](https://testnet.snowtrace.io/tx/0x9b63f533c66587fc014a6c2eb0a62cbf8d8b202ca05e9cb0207cae2f84913ea6);
the canary then completed at nonces `5` through `8`.

## Gate status

- Live Fuji deployment and bytecode/role verification: **PASS**
- Backend mint → convert → register → mark-used: **PASS**
- Exact event-key replay without rebroadcast: **PASS**
- Gas-limit and pre-broadcast nonce-gap regression tests: **PASS**
- Backend suite: **90 pass**, 3 external-DB tests skipped in the unit run and then
  **3/3 pass** against MySQL 8 in the integration run
- Smart contracts: compile **PASS**, **20/20 tests pass**
- Frontend production build: **PASS** (1,627 modules)
- Migration apply-twice/schema verification: **PASS** (9 migrations, 14 required tables)
- Production Docker build and API/frontend/MySQL/Redis health smoke: **PASS**
- Production dependency audit at high threshold: **PASS**; frontend retains two
  moderate React Router advisories requiring a planned breaking major upgrade
- Managed signer/KMS or HSM rehearsal: **NOT RUN**
- Independent smart-contract audit with no critical/high findings: **NOT RUN**

This evidence closes the M3 testnet engineering gate and allows M4 development to
start. It does **not** authorize Avalanche mainnet or real-money commercial use.
