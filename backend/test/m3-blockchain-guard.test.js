const test = require("node:test");
const assert = require("node:assert/strict");
const { ethers } = require("ethers");

const { BlockchainGuardService } = require("../src/services/blockchainGuard.service");

function guardFixture({ actualChainId = 43113, balance = 1000n, circuit = null } = {}) {
  const code = "0x6001600055";
  const calls = [];
  const pool = { async query(sql, params = []) {
    calls.push({ sql, params });
    if (sql.includes("SELECT state")) return [circuit ? [circuit] : [], []];
    return [{ affectedRows: 1 }, []];
  } };
  const provider = {
    async getNetwork() { return { chainId: BigInt(actualChainId) }; },
    async getCode() { return code; },
    async getBalance() { return balance; },
  };
  const signer = { async getAddress() { return "0x0000000000000000000000000000000000000011"; } };
  const manifest = {
    releaseId: "a".repeat(64),
    chainId: 43113,
    contracts: {
      TicketRight: {
        address: "0x0000000000000000000000000000000000000022",
        runtimeCodeHash: ethers.keccak256(code),
      },
    },
  };
  return {
    calls,
    service: new BlockchainGuardService({
      pool, provider, signer, manifest, expectedChainId: 43113, minBalanceWei: 100n,
    }),
  };
}

test("guard verifies chain, manifest code hash and relayer balance before broadcast", async () => {
  const { service } = guardFixture();
  const result = await service.assertReady("TicketRight");
  assert.equal(result.chainId, 43113);
  assert.equal(result.releaseId, "a".repeat(64));
  assert.equal(result.contractAddress, "0x0000000000000000000000000000000000000022");
});

test("guard opens the circuit immediately on wrong chain or low relayer balance", async () => {
  const wrongChain = guardFixture({ actualChainId: 1 });
  await assert.rejects(() => wrongChain.service.assertReady("TicketRight"), /chain/i);
  assert.equal(wrongChain.calls.some((call) => call.sql.includes("blockchain_circuit_breakers") && call.params.includes("CHAIN_MISMATCH")), true);

  const lowBalance = guardFixture({ balance: 1n });
  await assert.rejects(() => lowBalance.service.assertReady("TicketRight"), /balance/i);
  assert.equal(lowBalance.calls.some((call) => call.params.includes("RELAYER_LOW_BALANCE")), true);
});

test("an open circuit blocks broadcast without touching the provider", async () => {
  const { service } = guardFixture({ circuit: { state: "OPEN", retry_at: new Date(Date.now() + 60000), reason_code: "RPC_FAILURE" } });
  await assert.rejects(() => service.assertReady("TicketRight"), /circuit/i);
});
