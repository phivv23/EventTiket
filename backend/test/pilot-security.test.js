const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

test("pilot configuration rejects missing required secrets", () => {
  const { validateRuntimeConfig } = require("../src/config/runtime");
  assert.throws(
    () => validateRuntimeConfig({ APP_MODE: "pilot" }),
    /Missing required pilot configuration/
  );
});

test("development configuration permits explicit mock mode", () => {
  const { validateRuntimeConfig } = require("../src/config/runtime");
  const config = validateRuntimeConfig({ APP_MODE: "development" });
  assert.equal(config.allowMocks, true);
});

test("asymmetric QR signatures can be verified with public key only", () => {
  const { generateKeyPairSync } = crypto;
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const { signPayload, verifySignedPayload } = require("../src/qr/signature");
  const payload = { ticketId: "t-1", eventId: "e-1", slot: 7, nonce: "abc", keyVersion: "v1" };
  const signature = signPayload(payload, privateKey.export({ type: "pkcs8", format: "pem" }));
  assert.equal(
    verifySignedPayload(payload, signature, publicKey.export({ type: "spki", format: "pem" })),
    true
  );
  assert.equal(verifySignedPayload({ ...payload, eventId: "tampered" }, signature, publicKey.export({ type: "spki", format: "pem" })), false);
});

test("payment webhook validation rejects amount and currency mismatch", () => {
  const { validatePaymentAgainstOrder } = require("../src/services/paymentValidation");
  const order = { order_code: "VTK-1", final_amount: "100000", status: "PENDING_PAYMENT" };
  const base = { orderCode: "VTK-1", amount: 100000, currency: "VND", status: "PAID", transactionId: "txn-1" };
  assert.throws(() => validatePaymentAgainstOrder(order, { ...base, amount: 90000 }), /amount/i);
  assert.throws(() => validatePaymentAgainstOrder(order, { ...base, currency: "USD" }), /currency/i);
  assert.throws(() => validatePaymentAgainstOrder({ ...order, status: "CANCELLED" }, base), /order status/i);
  assert.doesNotThrow(() => validatePaymentAgainstOrder(order, base));
});
