const test = require("node:test");
const assert = require("node:assert/strict");

const { BlockchainDeliveryService } = require("../src/services/blockchainDelivery.service");

function receipt(overrides = {}) {
  return {
    status: 1,
    hash: `0x${"1".repeat(64)}`,
    to: "0x0000000000000000000000000000000000000022",
    blockHash: `0x${"a".repeat(64)}`,
    blockNumber: 100,
    gasUsed: 21000n,
    async confirmations() { return 3; },
    ...overrides,
  };
}

function deliveryFixture({ operationStatus = "PENDING", txHash = null, submittedAt = null } = {}) {
  const calls = [];
  const operation = {
    id: "chain-op-1", event_key: "MINT_RTB:rtb-1", status: operationStatus,
    action_type: "MINT_RTB", entity_type: "RTB", entity_id: "rtb-1", calldata_hash: `0x${"c".repeat(64)}`,
    nonce: 7, tx_hash: txHash, submitted_at: submittedAt,
    max_fee_per_gas: "100", max_priority_fee_per_gas: "20",
  };
  const repository = {
    async claimOperation(data) { calls.push(["claim", data]); return { ...operation }; },
    async markSubmitted(id, data) { calls.push(["submitted", id, data]); },
    async markConfirmed(id, data) { calls.push(["confirmed", id, data]); },
    async markReplaced(id, data) { calls.push(["replaced", id, data]); },
    async markFailed(id, data) { calls.push(["failed", id, data]); },
  };
  const provider = {
    async getTransactionCount() { return 7; },
    async getNetwork() { return { chainId: 43113n }; },
    async getTransactionReceipt() { return null; },
    async getBlockNumber() { return 102; },
    async getFeeData() { return { maxFeePerGas: 105n, maxPriorityFeePerGas: 21n }; },
  };
  const guard = {
    async assertReady() {
      return {
        chainId: 43113, releaseId: "a".repeat(64),
        contractAddress: "0x0000000000000000000000000000000000000022",
        relayerAddress: "0x0000000000000000000000000000000000000011",
      };
    },
    async openCircuit(code) { calls.push(["circuit", code]); },
  };
  const service = new BlockchainDeliveryService({
    repository, provider, signer: { async getAddress() { return "0x0000000000000000000000000000000000000011"; } },
    guard, requiredConfirmations: 2, replacementAfterMs: 60000,
    maxFeeCap: 200n, priorityFeeCap: 50n, timeoutMs: 1000,
  });
  return { service, repository, provider, guard, calls };
}

const baseInput = {
  eventKey: "MINT_RTB:rtb-1",
  outboxEventId: "outbox-1",
  actionType: "MINT_RTB",
  entityType: "RTB",
  entityId: "rtb-1",
  contractName: "TicketRight",
  calldataHash: `0x${"c".repeat(64)}`,
};

test("delivery persists submitted hash then confirms only a verified receipt", async () => {
  const { service, calls } = deliveryFixture();
  const confirmedReceipt = receipt();
  const result = await service.executeOperation({
    ...baseInput,
    async submit({ nonce }) {
      assert.equal(nonce, 7);
      return { hash: confirmedReceipt.hash, nonce, async wait() { return confirmedReceipt; } };
    },
    async parseReceipt() { return { tokenId: 42 }; },
  });
  assert.equal(result.tokenId, 42);
  assert.equal(calls.findIndex((call) => call[0] === "submitted") < calls.findIndex((call) => call[0] === "confirmed"), true);
  assert.equal(calls.find((call) => call[0] === "confirmed")[2].receiptBlockHash, confirmedReceipt.blockHash);
});

test("crash-after-broadcast recovery finalizes from on-chain operation key without rebroadcast", async () => {
  const { service, calls } = deliveryFixture();
  let broadcasts = 0;
  const recoveredReceipt = receipt({ hash: `0x${"2".repeat(64)}` });
  const result = await service.executeOperation({
    ...baseInput,
    async recover() { return { txHash: recoveredReceipt.hash, receipt: recoveredReceipt, result: { tokenId: 77 } }; },
    async submit() { broadcasts += 1; },
    async parseReceipt() { throw new Error("recovered result should be used"); },
  });
  assert.equal(result.tokenId, 77);
  assert.equal(broadcasts, 0);
  assert.equal(calls.some((call) => call[0] === "confirmed"), true);
});

test("stale submitted transaction is replaced with the same nonce and higher capped fees", async () => {
  const stale = new Date(Date.now() - 120000);
  const { service, calls } = deliveryFixture({ operationStatus: "SUBMITTED", txHash: `0x${"3".repeat(64)}`, submittedAt: stale });
  const replacementReceipt = receipt({ hash: `0x${"4".repeat(64)}` });
  const result = await service.executeOperation({
    ...baseInput,
    async submit({ nonce, replacement, fees }) {
      assert.equal(nonce, 7);
      assert.equal(replacement, true);
      assert.equal(fees.maxFeePerGas, 113n);
      return { hash: replacementReceipt.hash, nonce, async wait() { return replacementReceipt; } };
    },
    async parseReceipt() { return { tokenId: 88 }; },
  });
  assert.equal(result.tokenId, 88);
  assert.equal(calls.some((call) => call[0] === "replaced"), true);
});

test("receipt mismatch records failure and opens the circuit", async () => {
  const { service, calls } = deliveryFixture();
  const badReceipt = receipt({ to: "0x0000000000000000000000000000000000000099" });
  await assert.rejects(() => service.executeOperation({
    ...baseInput,
    async submit() { return { hash: badReceipt.hash, nonce: 7, async wait() { return badReceipt; } }; },
    async parseReceipt() { return {}; },
  }), /contract/i);
  assert.equal(calls.some((call) => call[0] === "failed"), true);
  assert.equal(calls.some((call) => call[0] === "circuit" && call[1] === "CONTRACT_MISMATCH"), true);
});

test("ethers replacement response confirms the mined replacement instead of failing the operation", async () => {
  const { service, calls } = deliveryFixture();
  const replacementReceipt = receipt({ hash: `0x${"5".repeat(64)}` });
  const result = await service.executeOperation({
    ...baseInput,
    async submit() {
      return { hash: `0x${"4".repeat(64)}`, async wait() {
        throw Object.assign(new Error("replaced"), {
          code: "TRANSACTION_REPLACED", cancelled: false,
          replacement: { hash: replacementReceipt.hash }, receipt: replacementReceipt,
        });
      } };
    },
    async parseReceipt() { return { tokenId: 99 }; },
  });
  assert.equal(result.txHash, replacementReceipt.hash);
  assert.equal(calls.some((call) => call[0] === "confirmed" && call[2].txHash === replacementReceipt.hash), true);
  assert.equal(calls.some((call) => call[0] === "failed"), false);
});

test("RPC outage before nonce allocation never broadcasts", async () => {
  const { service, provider, calls } = deliveryFixture();
  let broadcasts = 0;
  provider.getTransactionCount = async () => { throw Object.assign(new Error("RPC unavailable"), { code: "NETWORK_ERROR" }); };
  await assert.rejects(() => service.executeOperation({
    ...baseInput,
    async submit() { broadcasts += 1; },
    async parseReceipt() { return {}; },
  }), /RPC unavailable/);
  assert.equal(broadcasts, 0);
  assert.equal(calls.some((call) => call[0] === "claim"), false);
});

test("an event key cannot be reused with different calldata", async () => {
  const { service, calls } = deliveryFixture();
  await assert.rejects(() => service.executeOperation({
    ...baseInput, calldataHash: `0x${"d".repeat(64)}`,
    async submit() { throw new Error("must not broadcast"); },
    async parseReceipt() { return {}; },
  }), (error) => error.code === "CHAIN_EVENT_KEY_CONFLICT");
  assert.equal(calls.some((call) => call[0] === "submitted"), false);
});

test("delivery estimates gas before fee overrides and submits an explicit bounded gas limit", async () => {
  const { service } = deliveryFixture();
  service.provider.getBlock = async () => ({ gasLimit: 32000000n });
  const confirmedReceipt = receipt();
  const result = await service.executeOperation({
    ...baseInput,
    async estimateGas() { return 321160n; },
    async submit({ gasLimit }) {
      assert.equal(gasLimit, 385392n);
      return { hash: confirmedReceipt.hash, async wait() { return confirmedReceipt; } };
    },
    async parseReceipt() { return { tokenId: 101 }; },
  });
  assert.equal(result.tokenId, 101);
});
