const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { after } = require("node:test");

const integrationTest = process.env.M4_INTEGRATION_DB === "1" ? test : test.skip;
let integrationPool;
let integrationRedis;
after(async () => {
  if (integrationPool) await integrationPool.end();
  if (integrationRedis) await integrationRedis.quit();
});

integrationTest("M4 DB: provisioning, two-gate online/offline concurrency and replay safety", async () => {
  const pool = require("../src/config/database");
  integrationPool = pool;
  integrationRedis = require("../src/config/redis");
  const { CheckinService } = require("../src/services/checkin.service");
  const { signPayload } = require("../src/qr/signature");
  const { buildOfflineReceipt, hashSignedQr } = require("../src/domain/checkinSecurity");
  const suffix = Date.now().toString(36);
  const ids = {
    admin: `m4-admin-${suffix}`, organizer: `m4-org-${suffix}`, organizerOther: `m4-org2-${suffix}`,
    staffA: `m4-staff-a-${suffix}`, staffB: `m4-staff-b-${suffix}`,
    venue: `m4-venue-${suffix}`, event: `m4-event-${suffix}`, eventOther: `m4-event2-${suffix}`, category: `m4-cat-${suffix}`,
    rttA: `m4-rtt-a-${suffix}`, rttB: `m4-rtt-b-${suffix}`, ticketA: `m4-ticket-a-${suffix}`, ticketB: `m4-ticket-b-${suffix}`,
    deviceA: `m4-device-a-${suffix}`, deviceB: `m4-device-b-${suffix}`,
  };
  await pool.query(
    `INSERT INTO users (id,email,password_hash,full_name,role,status,email_verified) VALUES
     (?, ?, 'hash', 'M4 Admin', 'ADMIN', 'ACTIVE', 1), (?, ?, 'hash', 'M4 Organizer', 'ORGANIZER', 'ACTIVE', 1),
     (?, ?, 'hash', 'M4 Staff A', 'STAFF', 'ACTIVE', 1), (?, ?, 'hash', 'M4 Staff B', 'STAFF', 'ACTIVE', 1)`,
    [ids.admin, `${ids.admin}@test.local`, ids.organizer, `${ids.organizer}@test.local`, ids.staffA, `${ids.staffA}@test.local`, ids.staffB, `${ids.staffB}@test.local`]
  );
  await pool.query(
    "INSERT INTO users (id,email,password_hash,full_name,role,status,email_verified) VALUES (?, ?, 'hash', 'Other Organizer', 'ORGANIZER', 'ACTIVE', 1)",
    [ids.organizerOther, `${ids.organizerOther}@test.local`]
  );
  await pool.query("INSERT INTO venues (id,name,location,total_capacity) VALUES (?, 'M4 Venue', 'Hanoi', 10)", [ids.venue]);
  await pool.query(
    `INSERT INTO events (id,organizer_id,venue_id,name,slug,start_at,end_at,sales_status,event_status)
     VALUES (?, ?, ?, 'M4 Event', ?, DATE_SUB(NOW(), INTERVAL 1 HOUR), DATE_ADD(NOW(), INTERVAL 5 HOUR), 'CLOSED', 'LIVE')`,
    [ids.event, ids.organizer, ids.venue, `m4-event-${suffix}`]
  );
  await pool.query(
    `INSERT INTO events (id,organizer_id,venue_id,name,slug,start_at,end_at,sales_status,event_status)
     VALUES (?, ?, ?, 'Other Event', ?, DATE_SUB(NOW(), INTERVAL 1 HOUR), DATE_ADD(NOW(), INTERVAL 5 HOUR), 'CLOSED', 'LIVE')`,
    [ids.eventOther, ids.organizerOther, ids.venue, `m4-event2-${suffix}`]
  );
  await pool.query(
    `INSERT INTO ticket_categories (id,event_id,name,base_price,total_inventory,available_inventory,max_per_order,max_per_user)
     VALUES (?, ?, 'M4', 100000, 2, 0, 2, 2)`,
    [ids.category, ids.event]
  );
  for (const [rttId, ticketId, code] of [[ids.rttA, ids.ticketA, `M4A-${suffix}`], [ids.rttB, ids.ticketB, `M4B-${suffix}`]]) {
    await pool.query(
      `INSERT INTO rtts (id,event_id,category_id,token_id,owner_wallet,status)
       VALUES (?, ?, ?, ?, '0x00000000000000000000000000000000000000a4', 'MINTED')`,
      [rttId, ids.event, ids.category, rttId === ids.rttA ? 1001 : 1002]
    );
    await pool.query(
      `INSERT INTO tickets (id,ticket_code,rtt_id,event_id,owner_user_id,attendee_name,ticket_hash,status)
       VALUES (?, ?, ?, ?, ?, 'M4 Attendee', ?, 'ACTIVE')`,
      [ticketId, code, rttId, ids.event, ids.staffA, `0x${crypto.createHash("sha256").update(ticketId).digest("hex")}`]
    );
  }

  const server = crypto.generateKeyPairSync("ed25519");
  const devices = {
    A: crypto.generateKeyPairSync("ed25519"),
    B: crypto.generateKeyPairSync("ed25519"),
  };
  const asPublicPem = (pair) => pair.publicKey.export({ type: "spki", format: "pem" }).toString();
  const asPrivatePem = (pair) => pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const fixedNow = new Date("2026-08-25T04:00:00.000Z");
  const service = new CheckinService({
    pool,
    now: () => new Date(fixedNow),
    serverPublicKey: asPublicPem(server),
    signCatalog(payload) {
      const signed = { ...payload, keyVersion: "v1" };
      return { ...signed, signature: signPayload(signed, asPrivatePem(server)) };
    },
    async verifyQr(payload) {
      return { valid: true, ticketId: payload.ticketId, ticketCode: payload.ticketCode, eventId: ids.event, scope: payload.scope };
    },
  });
  await service.provisionDevice(ids.admin, { deviceId: ids.deviceA, name: "Gate A", publicKey: asPublicPem(devices.A), staffId: ids.staffA, eventId: ids.event, gateId: "GATE-A" });
  await service.provisionDevice(ids.admin, { deviceId: ids.deviceB, name: "Gate B", publicKey: asPublicPem(devices.B), staffId: ids.staffB, eventId: ids.event, gateId: "GATE-B" });
  await assert.rejects(
    () => service.provisionDevice(ids.organizerOther, {
      deviceId: ids.deviceA,
      name: "Hijacked Gate",
      publicKey: asPublicPem(devices.A),
      staffId: ids.staffB,
      eventId: ids.eventOther,
      gateId: "GATE-X",
    }),
    (error) => error.code === "DEVICE_OWNERSHIP_CONFLICT"
  );

  const onlineQr = { ticketId: ids.ticketA, ticketCode: `M4A-${suffix}`, eventId: ids.event, scope: { eventId: ids.event, gates: ["*"] }, signature: "stub" };
  const onlineResults = await Promise.all([
    service.scanAndVerify(ids.staffA, { qrPayload: onlineQr, gateId: "GATE-A", deviceId: ids.deviceA, scanId: crypto.randomUUID(), correlationId: "m4-online-a" }),
    service.scanAndVerify(ids.staffB, { qrPayload: onlineQr, gateId: "GATE-B", deviceId: ids.deviceB, scanId: crypto.randomUUID(), correlationId: "m4-online-b" }),
  ]);
  assert.equal(onlineResults.filter((result) => result.result === "SUCCESS").length, 1);
  assert.equal(onlineResults.filter((result) => result.reasonCode === "TICKET_ALREADY_USED").length, 1);
  const successfulOnline = onlineResults.find((result) => result.result === "SUCCESS");
  const replayedOnline = await service.scanAndVerify(ids.staffA, {
    qrPayload: onlineQr, gateId: "GATE-A", deviceId: ids.deviceA, scanId: successfulOnline.scanId, correlationId: "m4-online-replay",
  });
  assert.deepEqual(replayedOnline, successfulOnline);

  const [catalogA, catalogB] = await Promise.all([
    service.getEventOfflineCatalog(ids.staffA, ids.event, "GATE-A", ids.deviceA),
    service.getEventOfflineCatalog(ids.staffB, ids.event, "GATE-B", ids.deviceB),
  ]);
  function signedScan({ catalog, deviceId, gateId, pair }) {
    const qrPayload = { ticketId: ids.ticketB, ticketCode: `M4B-${suffix}`, eventId: ids.event, scope: { eventId: ids.event, gates: ["*"] }, signature: "stub" };
    const receipt = buildOfflineReceipt({
      scanId: crypto.randomUUID(), deviceId, ticketId: ids.ticketB, eventId: ids.event, gateId,
      scannedAt: fixedNow.toISOString(), qrHash: hashSignedQr(qrPayload), catalogRevision: catalog.revision, sequence: 1,
    });
    return { ...receipt, qrPayload, deviceSignature: signPayload(receipt, asPrivatePem(pair)) };
  }
  const scanA = signedScan({ catalog: catalogA, deviceId: ids.deviceA, gateId: "GATE-A", pair: devices.A });
  const scanB = signedScan({ catalog: catalogB, deviceId: ids.deviceB, gateId: "GATE-B", pair: devices.B });
  const offlineBatches = await Promise.all([
    service.syncOfflineCheckins(ids.staffA, { deviceId: ids.deviceA, catalog: catalogA, scans: [scanA], correlationId: "m4-offline-a" }),
    service.syncOfflineCheckins(ids.staffB, { deviceId: ids.deviceB, catalog: catalogB, scans: [scanB], correlationId: "m4-offline-b" }),
  ]);
  const offlineResults = offlineBatches.flatMap((batch) => batch.results);
  assert.equal(offlineResults.filter((result) => result.result === "SUCCESS").length, 1);
  assert.equal(
    offlineResults.filter((result) => result.result === "CONFLICT").length,
    1,
    `Expected a cross-gate conflict, received: ${JSON.stringify(offlineResults)}`
  );
  const [[conflicts]] = await pool.query("SELECT COUNT(*) AS count FROM operational_issues WHERE issue_key = ?", [`CHECKIN_CONFLICT:${ids.ticketB}`]);
  assert.equal(Number(conflicts.count), 1);

  const duplicateBatch = await service.syncOfflineCheckins(ids.staffA, { deviceId: ids.deviceA, catalog: catalogA, scans: [scanA], correlationId: "m4-offline-replay" });
  assert.equal(duplicateBatch.results[0].result, offlineResults.find((result) => result.scanId === scanA.scanId).result);

  const invalidReceipt = signedScan({ catalog: catalogA, deviceId: ids.deviceA, gateId: "GATE-A", pair: devices.A });
  invalidReceipt.sequence = 2;
  invalidReceipt.deviceSignature = signPayload(
    buildOfflineReceipt(invalidReceipt),
    asPrivatePem(devices.B)
  );
  const invalidBatch = await service.syncOfflineCheckins(ids.staffA, {
    deviceId: ids.deviceA,
    catalog: catalogA,
    scans: [invalidReceipt],
    correlationId: "m4-offline-invalid-signature",
  });
  assert.equal(invalidBatch.results[0].reasonCode, "DEVICE_SIGNATURE_INVALID");
  const [invalidAttempts] = await pool.query(
    "SELECT result, reason_code FROM checkin_attempts WHERE scan_id = ?",
    [invalidReceipt.scanId]
  );
  assert.deepEqual(invalidAttempts[0], { result: "REJECTED", reason_code: "DEVICE_SIGNATURE_INVALID" });

  const failingService = new CheckinService({
    pool,
    now: () => new Date(fixedNow),
    async verifyQr() { throw Object.assign(new Error("simulated verifier outage"), { code: "QR_VERIFIER_UNAVAILABLE" }); },
  });
  const failedOnlineScanId = crypto.randomUUID();
  await assert.rejects(
    () => failingService.scanAndVerify(ids.staffA, {
      qrPayload: onlineQr,
      gateId: "GATE-A",
      deviceId: ids.deviceA,
      scanId: failedOnlineScanId,
      correlationId: "m4-online-verifier-failure",
    }),
    (error) => error.code === "QR_VERIFIER_UNAVAILABLE"
  );
  const [failedOnlineAttempts] = await pool.query(
    "SELECT result, reason_code FROM checkin_attempts WHERE scan_id = ?",
    [failedOnlineScanId]
  );
  assert.deepEqual(failedOnlineAttempts[0], { result: "REJECTED", reason_code: "CHECKIN_PROCESSING_FAILED" });

  await service.revokeDevice(ids.admin, ids.deviceA);
  await assert.rejects(() => service.getEventOfflineCatalog(ids.staffA, ids.event, "GATE-A", ids.deviceA), (error) => error.code === "SCANNER_NOT_ACTIVE");
});
