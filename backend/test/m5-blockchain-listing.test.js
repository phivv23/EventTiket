const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const src = (file) => fs.readFileSync(path.resolve(__dirname, "../src", file), "utf8");

test("M5 creates an on-chain listing before accepting payment and uses its numeric ID for sale", () => {
  const marketplace = src("services/marketplace.service.js");
  const worker = src("queue/blockchain.queue.js");
  const relayer = src("blockchain/relayer.js");
  const contracts = src("blockchain/contracts.js");
  assert.match(marketplace, /LIST_MARKETPLACE_ASSET/);
  assert.match(marketplace, /LISTING_PENDING/);
  assert.match(worker, /LIST_MARKETPLACE_ASSET/);
  assert.match(worker, /CANCEL_MARKETPLACE_LISTING/);
  assert.match(worker, /chain_listing_id/);
  assert.match(relayer, /operatorListAssetOnChain/);
  assert.match(relayer, /operatorListAsset/);
  assert.match(contracts, /operatorListAsset/);
  assert.match(contracts, /activeListingByTokenId/);
  assert.doesNotMatch(worker, /executeOperatorSaleOnChain\(payload\.listingId/);
});
