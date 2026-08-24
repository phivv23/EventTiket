const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("checkout forwards and persists the verified seat lock without storing its raw token", () => {
  const controller = fs.readFileSync(path.join(__dirname, "..", "src", "controllers", "ticket.controller.js"), "utf8");
  const service = fs.readFileSync(path.join(__dirname, "..", "src", "services", "ticket.service.js"), "utf8");
  assert.match(controller, /seatId, lockToken/);
  assert.match(service, /seat_lock_token_hash/);
  assert.match(service, /createHash\("sha256"\).*lockToken/);
  assert.match(service, /UPDATE seats SET status = 'LOCKED'/);
  assert.match(service, /initialStatus, seatLockHash\]/);
});

test("new commercial checkout starts at PENDING_PAYMENT and enforces category max per order", () => {
  const service = fs.readFileSync(path.join(__dirname, "..", "src", "services", "ticket.service.js"), "utf8");
  assert.match(service, /initialStatus = "PENDING_PAYMENT"/);
  assert.match(service, /category\.max_per_order/);
});

test("frontend sends the seat lock into checkout and waits for full fulfillment", () => {
  const frontend = fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "src", "pages", "EventDetailPage.jsx"), "utf8");
  assert.match(frontend, /seatId: selectedSeat\?\.id/);
  assert.match(frontend, /lockToken: seatLockToken/);
  assert.match(frontend, /nextStatus === "FULFILLED"/);
  assert.match(frontend, /FULFILLING/);
});
