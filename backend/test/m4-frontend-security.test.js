const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("M4 scanner stores keys and offline state in encrypted IndexedDB", () => {
  const store = fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "src", "services", "offlineScannerStore.js"), "utf8");
  const page = fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "src", "pages", "ScanCheckinPage.jsx"), "utf8");
  assert.match(store, /indexedDB/);
  assert.match(store, /AES-GCM/);
  assert.match(store, /Ed25519/);
  assert.match(store, /deviceSignature/);
  assert.doesNotMatch(page, /localStorage\.setItem\("vietticket_offline_(used|queue)/);
  assert.match(page, /catalogRevision/);
  assert.match(page, /deviceId/);
  assert.match(page, /t\.id === ticketId && t\.code === parsedPayload\.ticketCode/);
  assert.match(page, /catalogData\.keyVersion !== keyRes\.data\.keyVersion/);
  assert.match(store, /navigator\.locks/);
});
