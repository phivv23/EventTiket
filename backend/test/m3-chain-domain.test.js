const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildOperationKey,
  assertConfirmedReceipt,
  calculateReplacementFees,
  calculateBufferedGasLimit,
} = require("../src/domain/chainDelivery");

test("operation key is deterministic and scoped to the outbox event", () => {
  const first = buildOperationKey("MINT_RTB:rtb-123");
  const second = buildOperationKey("MINT_RTB:rtb-123");
  const other = buildOperationKey("MINT_RTB:rtb-124");
  assert.match(first, /^0x[0-9a-f]{64}$/);
  assert.equal(first, second);
  assert.notEqual(first, other);
});

test("receipt confirmation rejects wrong chain, contract, status, block and depth", () => {
  const receipt = {
    status: 1,
    to: "0x0000000000000000000000000000000000000011",
    blockHash: `0x${"a".repeat(64)}`,
    blockNumber: 100,
  };
  assert.doesNotThrow(() => assertConfirmedReceipt({
    receipt, actualChainId: 43113, expectedChainId: 43113,
    expectedContract: receipt.to, confirmationCount: 3, requiredConfirmations: 2,
  }));
  assert.throws(() => assertConfirmedReceipt({ receipt, actualChainId: 1, expectedChainId: 43113, expectedContract: receipt.to, confirmationCount: 3, requiredConfirmations: 2 }), /chain/i);
  assert.throws(() => assertConfirmedReceipt({ receipt, actualChainId: 43113, expectedChainId: 43113, expectedContract: "0x0000000000000000000000000000000000000022", confirmationCount: 3, requiredConfirmations: 2 }), /contract/i);
  assert.throws(() => assertConfirmedReceipt({ receipt: { ...receipt, status: 0 }, actualChainId: 43113, expectedChainId: 43113, expectedContract: receipt.to, confirmationCount: 3, requiredConfirmations: 2 }), /status/i);
  assert.throws(() => assertConfirmedReceipt({ receipt: { ...receipt, blockHash: null }, actualChainId: 43113, expectedChainId: 43113, expectedContract: receipt.to, confirmationCount: 3, requiredConfirmations: 2 }), /block/i);
  assert.throws(() => assertConfirmedReceipt({ receipt, actualChainId: 43113, expectedChainId: 43113, expectedContract: receipt.to, confirmationCount: 1, requiredConfirmations: 2 }), /confirmation/i);
});

test("replacement fee bump is monotonic and never exceeds configured caps", () => {
  assert.deepEqual(calculateReplacementFees({
    previousMaxFeePerGas: 100n,
    previousMaxPriorityFeePerGas: 20n,
    suggestedMaxFeePerGas: 105n,
    suggestedMaxPriorityFeePerGas: 21n,
    maxFeeCap: 200n,
    priorityFeeCap: 50n,
  }), { maxFeePerGas: 113n, maxPriorityFeePerGas: 23n });
  assert.throws(() => calculateReplacementFees({
    previousMaxFeePerGas: 190n,
    previousMaxPriorityFeePerGas: 49n,
    suggestedMaxFeePerGas: 300n,
    suggestedMaxPriorityFeePerGas: 100n,
    maxFeeCap: 200n,
    priorityFeeCap: 50n,
  }), /cap/i);
});

test("gas estimation is buffered in gas units and capped below the live block limit", () => {
  assert.equal(calculateBufferedGasLimit({ estimatedGas: 321160n, blockGasLimit: 32000000n }), 385392n);
  assert.throws(
    () => calculateBufferedGasLimit({ estimatedGas: 30000000n, blockGasLimit: 32000000n }),
    (error) => error.code === "GAS_LIMIT_EXCEEDED"
  );
});
