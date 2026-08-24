const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function source(relative) {
  return fs.readFileSync(path.join(__dirname, "..", "src", ...relative.split("/")), "utf8");
}

test("worker delegates durable receipt lifecycle and never writes duplicate chain records", () => {
  const worker = source("queue/blockchain.queue.js");
  assert.match(worker, /event_key/);
  assert.match(worker, /outboxEventId/);
  assert.doesNotMatch(worker, /INSERT INTO blockchain_transactions/);
  assert.doesNotMatch(worker, /31337/);
  assert.match(worker, /beginTransaction\(\)/);
  assert.match(worker, /WHERE id = \? AND status = 'PROCESSING'/);
});

test("relayer uses operation-key mint and has no best-effort database writes", () => {
  const relayer = source("blockchain/relayer.js");
  assert.match(relayer, /mintRTBWithOperationKey/);
  assert.match(relayer, /tokenByOperationKey/);
  assert.match(relayer, /executeOperation/);
  assert.doesNotMatch(relayer, /pool\.query/);
  assert.doesNotMatch(relayer, /chain_id[^\n]*31337/);
  assert.doesNotMatch(relayer, /let tokenId = 1/);
});

test("outbox producer can enqueue without loading any signer or relayer key", () => {
  const poller = source("services/outboxPoller.service.js");
  const queueClient = source("queue/blockchainQueue.client.js");
  const blockchainConfig = source("config/blockchain.js");
  assert.match(poller, /blockchainQueue\.client/);
  assert.doesNotMatch(queueClient, /relayer|RELAYER_PRIVATE_KEY|blockchain\/contracts/);
  assert.match(blockchainConfig, /getRelayerSigner/);
  for (const producer of ["services/checkin.service.js", "services/marketplace.service.js", "services/ticket.service.js"]) {
    const producerSource = source(producer);
    assert.doesNotMatch(producerSource, /blockchainQueue|blockchain\.queue/);
  }
  assert.match(source("services/ticket.service.js"), /REGISTER_TICKET:[^`]*\$\{ticketId\}/);
});
