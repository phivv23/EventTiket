const crypto = require("node:crypto");
const { canonicalize, verifySignedPayload } = require("../qr/signature");

function securityError(code, message) {
  return Object.assign(new Error(message), { code, statusCode: 400 });
}

function hashCanonical(value) {
  return crypto.createHash("sha256").update(canonicalize(value)).digest("hex");
}

function hashSignedQr(qrPayload) {
  if (!qrPayload || typeof qrPayload !== "object") throw securityError("QR_PAYLOAD_INVALID", "Signed QR payload is required");
  return hashCanonical(qrPayload);
}

function buildOfflineReceipt(input) {
  const required = ["scanId", "deviceId", "ticketId", "eventId", "gateId", "scannedAt", "qrHash", "catalogRevision"];
  for (const field of required) if (!input[field]) throw securityError("DEVICE_RECEIPT_INVALID", `Missing device receipt field: ${field}`);
  const sequence = Number(input.sequence);
  if (!Number.isSafeInteger(sequence) || sequence <= 0) throw securityError("DEVICE_RECEIPT_INVALID", "Device sequence must be a positive integer");
  return {
    scanId: String(input.scanId),
    deviceId: String(input.deviceId),
    ticketId: String(input.ticketId),
    eventId: String(input.eventId),
    gateId: String(input.gateId),
    scannedAt: new Date(input.scannedAt).toISOString(),
    qrHash: String(input.qrHash).toLowerCase(),
    catalogRevision: String(input.catalogRevision),
    sequence,
  };
}

function validateCatalogEnvelope(catalog, { serverPublicKey, eventId, gateId, deviceId }) {
  if (!catalog || typeof catalog !== "object" || !catalog.signature) throw securityError("CATALOG_INVALID", "Signed catalog is required");
  const { signature, ...payload } = catalog;
  if (!verifySignedPayload(payload, signature, serverPublicKey)) throw securityError("CATALOG_SIGNATURE_INVALID", "Catalog signature is invalid");
  for (const field of ["eventId", "gateId", "deviceId", "revision", "issuedAt", "expiresAt", "keyVersion"]) {
    if (!payload[field]) throw securityError("CATALOG_INVALID", `Catalog field is missing: ${field}`);
  }
  if (payload.eventId !== eventId || payload.gateId !== gateId || payload.deviceId !== deviceId) {
    throw securityError("CATALOG_SCOPE_MISMATCH", "Catalog event, gate or device scope does not match");
  }
  const issuedAt = new Date(payload.issuedAt).getTime();
  const expiresAt = new Date(payload.expiresAt).getTime();
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || expiresAt <= issuedAt) {
    throw securityError("CATALOG_WINDOW_INVALID", "Catalog validity window is invalid");
  }
  return { ...payload, signature, catalogHash: hashCanonical(catalog) };
}

function validateOfflineReceipt(scan, { devicePublicKey, catalog, previousSequence, now = new Date(), clockSkewMs = 300000 }) {
  if (!scan?.deviceSignature || !scan?.qrPayload) throw securityError("DEVICE_RECEIPT_INVALID", "Signed device receipt and QR payload are required");
  const receipt = buildOfflineReceipt(scan);
  if (receipt.catalogRevision !== catalog.revision) throw securityError("CATALOG_REVISION_MISMATCH", "Receipt catalog revision does not match");
  if (receipt.deviceId !== catalog.deviceId || receipt.eventId !== catalog.eventId || receipt.gateId !== catalog.gateId) {
    throw securityError("DEVICE_RECEIPT_SCOPE_MISMATCH", "Receipt device, event or gate does not match the signed catalog");
  }
  if (receipt.sequence <= Number(previousSequence || 0)) throw securityError("DEVICE_SEQUENCE_REPLAY", "Device sequence was already used or rolled back");

  const scannedAt = new Date(receipt.scannedAt).getTime();
  const issuedAt = new Date(catalog.issuedAt).getTime();
  const expiresAt = new Date(catalog.expiresAt).getTime();
  const nowMs = new Date(now).getTime();
  if (scannedAt < issuedAt || scannedAt > expiresAt) throw securityError("SCAN_OUTSIDE_CATALOG_WINDOW", "Scan time is outside the signed catalog window");
  if (scannedAt > nowMs + Number(clockSkewMs)) throw securityError("DEVICE_CLOCK_INVALID", "Scanner clock is too far in the future");
  if (hashSignedQr(scan.qrPayload) !== receipt.qrHash) throw securityError("QR_HASH_MISMATCH", "Receipt QR hash does not match the supplied QR");
  if (!verifySignedPayload(receipt, scan.deviceSignature, devicePublicKey)) throw securityError("DEVICE_SIGNATURE_INVALID", "Device receipt signature is invalid");
  return receipt;
}

module.exports = {
  hashCanonical,
  hashSignedQr,
  buildOfflineReceipt,
  validateCatalogEnvelope,
  validateOfflineReceipt,
};
