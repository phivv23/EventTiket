const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const { signPayload } = require("../src/qr/signature");
const {
  hashSignedQr,
  buildOfflineReceipt,
  validateCatalogEnvelope,
  validateOfflineReceipt,
} = require("../src/domain/checkinSecurity");

function pem(key, type) {
  return key.export({ type, format: "pem" });
}

test("M4 verifies exact signed catalog scope and rejects tampering", () => {
  const server = crypto.generateKeyPairSync("ed25519");
  const payload = {
    eventId: "event-1", gateId: "gate-a", deviceId: "device-1", revision: "rev-1",
    issuedAt: "2026-08-25T01:00:00.000Z", expiresAt: "2026-08-25T05:00:00.000Z",
    keyVersion: "v1", ticketCount: 1, tickets: [{ id: "ticket-1", code: "T-1", hash: "hash-1" }],
  };
  const catalog = { ...payload, signature: signPayload(payload, pem(server.privateKey, "pkcs8")) };
  const verified = validateCatalogEnvelope(catalog, {
    serverPublicKey: pem(server.publicKey, "spki"), eventId: "event-1", gateId: "gate-a", deviceId: "device-1",
  });
  assert.equal(verified.revision, "rev-1");
  assert.throws(() => validateCatalogEnvelope({ ...catalog, gateId: "gate-b" }, {
    serverPublicKey: pem(server.publicKey, "spki"), eventId: "event-1", gateId: "gate-b", deviceId: "device-1",
  }), (error) => error.code === "CATALOG_SIGNATURE_INVALID");
});

test("M4 device receipt binds QR hash, catalog, monotonic sequence and scan window", () => {
  const device = crypto.generateKeyPairSync("ed25519");
  const qrPayload = { ticketId: "ticket-1", eventId: "event-1", slot: 119257200, nonce: "n-1", keyVersion: "v1", signature: "server-signature" };
  const receipt = buildOfflineReceipt({
    scanId: "scan-1", deviceId: "device-1", ticketId: "ticket-1", eventId: "event-1", gateId: "gate-a",
    scannedAt: "2026-09-07T01:00:00.000Z", qrHash: hashSignedQr(qrPayload), catalogRevision: "rev-1", sequence: 8,
  });
  const scan = { ...receipt, qrPayload, deviceSignature: signPayload(receipt, pem(device.privateKey, "pkcs8")) };
  const catalog = {
    eventId: "event-1", gateId: "gate-a", deviceId: "device-1",
    issuedAt: "2026-09-07T00:00:00.000Z", expiresAt: "2026-09-07T04:00:00.000Z", revision: "rev-1",
  };
  const verified = validateOfflineReceipt(scan, {
    devicePublicKey: pem(device.publicKey, "spki"), catalog, previousSequence: 7,
    now: new Date("2026-09-07T01:01:00.000Z"), clockSkewMs: 300000,
  });
  assert.equal(verified.sequence, 8);
  assert.throws(() => validateOfflineReceipt({ ...scan, sequence: 7 }, {
    devicePublicKey: pem(device.publicKey, "spki"), catalog, previousSequence: 7,
    now: new Date("2026-09-07T01:01:00.000Z"), clockSkewMs: 300000,
  }), (error) => error.code === "DEVICE_SEQUENCE_REPLAY");
  assert.throws(() => validateOfflineReceipt({ ...scan, qrPayload: { ...qrPayload, ticketId: "ticket-2" } }, {
    devicePublicKey: pem(device.publicKey, "spki"), catalog, previousSequence: 7,
    now: new Date("2026-09-07T01:01:00.000Z"), clockSkewMs: 300000,
  }), (error) => error.code === "QR_HASH_MISMATCH");
  const wrongGateReceipt = { ...receipt, gateId: "gate-b" };
  assert.throws(() => validateOfflineReceipt({
    ...wrongGateReceipt,
    qrPayload,
    deviceSignature: signPayload(wrongGateReceipt, pem(device.privateKey, "pkcs8")),
  }, {
    devicePublicKey: pem(device.publicKey, "spki"), catalog, previousSequence: 7,
    now: new Date("2026-09-07T01:01:00.000Z"), clockSkewMs: 300000,
  }), (error) => error.code === "DEVICE_RECEIPT_SCOPE_MISMATCH");
});

test("M4 rejects device clock rollback and scans outside the signed catalog window", () => {
  const device = crypto.generateKeyPairSync("ed25519");
  const qrPayload = { ticketId: "ticket-1", eventId: "event-1", slot: 1, nonce: "n", keyVersion: "v1", signature: "s" };
  const base = buildOfflineReceipt({
    scanId: "scan-time", deviceId: "device-1", ticketId: "ticket-1", eventId: "event-1", gateId: "gate-a",
    scannedAt: "2026-09-07T06:00:00.000Z", qrHash: hashSignedQr(qrPayload), catalogRevision: "rev-1", sequence: 1,
  });
  const scan = { ...base, qrPayload, deviceSignature: signPayload(base, pem(device.privateKey, "pkcs8")) };
  assert.throws(() => validateOfflineReceipt(scan, {
    devicePublicKey: pem(device.publicKey, "spki"), previousSequence: 0,
    catalog: { eventId: "event-1", gateId: "gate-a", deviceId: "device-1", issuedAt: "2026-09-07T00:00:00.000Z", expiresAt: "2026-09-07T04:00:00.000Z", revision: "rev-1" },
    now: new Date("2026-09-07T01:00:00.000Z"), clockSkewMs: 300000,
  }), (error) => new Set(["SCAN_OUTSIDE_CATALOG_WINDOW", "DEVICE_CLOCK_INVALID"]).has(error.code));
});
