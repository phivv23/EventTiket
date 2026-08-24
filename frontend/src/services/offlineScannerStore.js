const DB_NAME = "vietticket-secure-scanner";
const STORE_NAME = "scanner-state";
const IDENTITY_KEY = "identity";
const OFFLINE_STATE_KEY = "offline-state";
let fallbackLock = Promise.resolve();

async function withScannerLock(operation) {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request("vietticket-secure-scanner-state", operation);
  }
  const current = fallbackLock.then(operation, operation);
  fallbackLock = current.catch(() => undefined);
  return current;
}

export const canonicalize = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
};

const bytesToBase64Url = (bytes) => {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const base64UrlToBytes = (value) => Uint8Array.from(
  atob(value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=")),
  (character) => character.charCodeAt(0)
);

const spkiToPem = (spki) => {
  const unpadded = bytesToBase64Url(spki).replace(/-/g, "+").replace(/_/g, "/");
  const base64 = unpadded.padEnd(Math.ceil(unpadded.length / 4) * 4, "=");
  const lines = base64.match(/.{1,64}/g)?.join("\n") || base64;
  return `-----BEGIN PUBLIC KEY-----\n${lines}\n-----END PUBLIC KEY-----\n`;
};

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function dbOperation(mode, operation) {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const store = transaction.objectStore(STORE_NAME);
      const request = operation(store);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

const getRecord = (key) => dbOperation("readonly", (store) => store.get(key));
const putRecord = (key, value) => dbOperation("readwrite", (store) => store.put(value, key));

async function createIdentity() {
  const generated = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const [privatePkcs8, publicSpki] = await Promise.all([
    crypto.subtle.exportKey("pkcs8", generated.privateKey),
    crypto.subtle.exportKey("spki", generated.publicKey),
  ]);
  const privateKey = await crypto.subtle.importKey("pkcs8", privatePkcs8, { name: "Ed25519" }, false, ["sign"]);
  const aesKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const identity = {
    deviceId: `scanner-${crypto.randomUUID()}`,
    publicKeyPem: spkiToPem(publicSpki),
    privateKey,
    aesKey,
    sequence: 0,
  };
  await putRecord(IDENTITY_KEY, identity);
  return identity;
}

async function ensureScannerIdentityUnlocked() {
  return (await getRecord(IDENTITY_KEY)) || createIdentity();
}

export async function ensureScannerIdentity() {
  return withScannerLock(ensureScannerIdentityUnlocked);
}

async function encryptJson(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(value));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return { iv: bytesToBase64Url(iv), ciphertext: bytesToBase64Url(ciphertext) };
}

async function decryptJson(key, envelope, fallback) {
  if (!envelope) return fallback;
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64UrlToBytes(envelope.iv) },
      key,
      base64UrlToBytes(envelope.ciphertext)
    );
    return JSON.parse(new TextDecoder().decode(plaintext));
  } catch (_) {
    throw new Error("Dữ liệu offline đã bị thay đổi hoặc không thể giải mã");
  }
}

async function loadOfflineStateUnlocked(identity = null) {
  identity ||= await ensureScannerIdentityUnlocked();
  return decryptJson(identity.aesKey, await getRecord(OFFLINE_STATE_KEY), { catalog: null, serverPublicKey: null, queue: [], used: [] });
}

export async function loadOfflineState() {
  return withScannerLock(() => loadOfflineStateUnlocked());
}

async function saveOfflineStateUnlocked(state, identity = null) {
  identity ||= await ensureScannerIdentityUnlocked();
  await putRecord(OFFLINE_STATE_KEY, await encryptJson(identity.aesKey, state));
  return state;
}

export async function saveOfflineCatalog(catalog, serverPublicKey) {
  return withScannerLock(async () => {
    const identity = await ensureScannerIdentityUnlocked();
    const state = await loadOfflineStateUnlocked(identity);
    return saveOfflineStateUnlocked({ ...state, catalog, serverPublicKey }, identity);
  });
}

export async function hashSignedQr(qrPayload) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalize(qrPayload)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createSignedOfflineScan({ ticketId, eventId, gateId, scannedAt, qrPayload, catalogRevision }) {
  return withScannerLock(async () => {
    const identity = await ensureScannerIdentityUnlocked();
    const state = await loadOfflineStateUnlocked(identity);
    if (state.used.includes(ticketId)) throw new Error("Vé đã được quét trên thiết bị này");
    const sequence = Number(identity.sequence || 0) + 1;
    const receipt = {
      scanId: crypto.randomUUID(), deviceId: identity.deviceId, ticketId, eventId, gateId,
      scannedAt: new Date(scannedAt).toISOString(), qrHash: await hashSignedQr(qrPayload),
      catalogRevision, sequence,
    };
    const signature = await crypto.subtle.sign("Ed25519", identity.privateKey, new TextEncoder().encode(canonicalize(receipt)));
    const scan = { ...receipt, qrPayload, deviceSignature: bytesToBase64Url(signature) };
    await putRecord(IDENTITY_KEY, { ...identity, sequence });
    await saveOfflineStateUnlocked({ ...state, queue: [...state.queue, scan], used: [...state.used, ticketId] }, identity);
    return scan;
  });
}

export async function clearSyncedScans(scanIds) {
  return withScannerLock(async () => {
    const identity = await ensureScannerIdentityUnlocked();
    const completed = new Set(scanIds);
    const state = await loadOfflineStateUnlocked(identity);
    return saveOfflineStateUnlocked({ ...state, queue: state.queue.filter((scan) => !completed.has(scan.scanId)) }, identity);
  });
}

export async function verifyServerSignature(payload, signature, pem) {
  const body = pem.replace(/-----[^-]+-----|\s/g, "");
  const spki = Uint8Array.from(atob(body), (character) => character.charCodeAt(0));
  const key = await crypto.subtle.importKey("spki", spki, { name: "Ed25519" }, false, ["verify"]);
  return crypto.subtle.verify("Ed25519", key, base64UrlToBytes(signature), new TextEncoder().encode(canonicalize(payload)));
}
