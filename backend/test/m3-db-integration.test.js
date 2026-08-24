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
  const eventKey = `M3_TEST:${Date.now()}`;
  const input = {
    eventKey, actionType: "MINT_RTB", entityType: "RTB", entityId: "m3-integration-entity",
    chainId: 43113, contractAddress: "0x0000000000000000000000000000000000000001",
    relayerAddress: "0x0000000000000000000000000000000000000002",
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

    const rotatedAddress = "0x0000000000000000000000000000000000000003";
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
