const test = require("node:test");
const assert = require("node:assert/strict");

test("M3 DB: concurrent claims share one operation and one nonce", { skip: process.env.M3_INTEGRATION_DB !== "1" }, async () => {
  const mysql = require("mysql2/promise");
  const pool = mysql.createPool({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: process.env.DB_NAME, connectionLimit: 4,
  });
  const { ChainTransactionRepository } = require("../src/services/chainTransactionRepository");
  const repository = new ChainTransactionRepository({ pool });
  const suffix = Date.now();
  const eventKey = `M3_TEST:${suffix}`;
  const relayerAddress = `0x${suffix.toString(16).padStart(40, "0").slice(-40)}`;
  const input = {
    eventKey, actionType: "MINT_RTB", entityType: "RTB", entityId: "m3-integration-entity",
    chainId: 43113, contractAddress: "0x0000000000000000000000000000000000000001",
    relayerAddress,
    calldataHash: `0x${"a".repeat(64)}`, releaseId: "b".repeat(64), requiredConfirmations: 2, networkNonce: 17,
  };
  try {
    const [first, second] = await Promise.all([repository.claimOperation(input), repository.claimOperation(input)]);
    assert.equal(first.id, second.id);
    assert.equal(Number(first.nonce), 17);
    const [operations] = await pool.query("SELECT id, nonce FROM blockchain_transactions WHERE event_key = ?", [eventKey]);
    assert.equal(operations.length, 1);
    assert.equal(Number(operations[0].nonce), 17);
    const [nonceRows] = await pool.query("SELECT next_nonce FROM relayer_nonces WHERE chain_id = ? AND relayer_address = ?", [43113, input.relayerAddress]);
    assert.equal(Number(nonceRows[0].next_nonce), 18);

    const rotatedAddress = `0x${(suffix + 1).toString(16).padStart(40, "0").slice(-40)}`;
    const rotated = await repository.claimOperation({
      ...input, eventKey: `${eventKey}:ROTATED`, relayerAddress: rotatedAddress, networkNonce: 3,
    });
    assert.equal(Number(rotated.nonce), 3);
    const [rotatedRows] = await pool.query("SELECT next_nonce FROM relayer_nonces WHERE chain_id = ? AND relayer_address = ?", [43113, rotatedAddress]);
    assert.equal(Number(rotatedRows[0].next_nonce), 4);
  } finally {
    await pool.end();
  }
});

test("M3 DB: a pre-broadcast failure does not leave a nonce gap", { skip: process.env.M3_INTEGRATION_DB !== "1" }, async () => {
  const mysql = require("mysql2/promise");
  const pool = mysql.createPool({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: process.env.DB_NAME, connectionLimit: 2,
  });
  const { ChainTransactionRepository } = require("../src/services/chainTransactionRepository");
  const repository = new ChainTransactionRepository({ pool });
  const suffix = Date.now();
  const relayerAddress = `0x${suffix.toString(16).padStart(40, "0").slice(-40)}`;
  const base = {
    actionType: "MINT_RTB", entityType: "RTB", entityId: "m3-gap-test",
    chainId: 43113, contractAddress: "0x0000000000000000000000000000000000000001",
    relayerAddress, releaseId: "b".repeat(64), requiredConfirmations: 2, networkNonce: 20,
  };
  try {
    const failed = await repository.claimOperation({
      ...base, eventKey: `M3_GAP_FAILED:${suffix}`, calldataHash: `0x${"a".repeat(64)}`,
    });
    assert.equal(Number(failed.nonce), 20);
    await repository.markFailed(failed.id, { code: "GAS_ESTIMATE_INVALID", error: new Error("not broadcast") });

    const replacement = await repository.claimOperation({
      ...base, eventKey: `M3_GAP_REPLACEMENT:${suffix}`, calldataHash: `0x${"c".repeat(64)}`,
    });
    assert.equal(Number(replacement.nonce), 20);
  } finally {
    await pool.end();
  }
});
