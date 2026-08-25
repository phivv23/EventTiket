const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const integrationTest = process.env.M7_INTEGRATION_DB === "1" ? test : test.skip;
let integrationPool;

after(async () => {
  if (integrationPool) await integrationPool.end();
  const redis = require("../src/config/redis");
  if (redis.status !== "end") await redis.quit().catch(() => redis.disconnect());
});

integrationTest("M7 DB: two buyers racing for the final inventory create exactly one order", async () => {
  const pool = require("../src/config/database");
  const ticketService = require("../src/services/ticket.service");
  integrationPool = pool;
  const suffix = `${Date.now().toString(36)}${crypto.randomBytes(2).toString("hex")}`;
  const organizerId = `m7-org-${suffix}`;
  const buyerA = `m7-a-${suffix}`;
  const buyerB = `m7-b-${suffix}`;
  const venueId = `m7-v-${suffix}`;
  const eventId = `m7-e-${suffix}`;
  const categoryId = `m7-c-${suffix}`;
  const walletA = `0x${crypto.createHash("sha256").update(`${suffix}:a`).digest("hex").slice(0, 40)}`;
  const walletB = `0x${crypto.createHash("sha256").update(`${suffix}:b`).digest("hex").slice(0, 40)}`;

  await pool.query(
    `INSERT INTO users (id,email,password_hash,full_name,role,status,email_verified) VALUES
     (?, ?, 'hash', 'M7 Organizer', 'ORGANIZER', 'ACTIVE', 1),
     (?, ?, 'hash', 'M7 Buyer A', 'CUSTOMER', 'ACTIVE', 1),
     (?, ?, 'hash', 'M7 Buyer B', 'CUSTOMER', 'ACTIVE', 1)`,
    [organizerId, `${organizerId}@example.test`, buyerA, `${buyerA}@example.test`, buyerB, `${buyerB}@example.test`]
  );
  await pool.query(
    `INSERT INTO wallets (id,user_id,address,wallet_type,status) VALUES
     (?, ?, ?, 'CUSTODIAL', 'ACTIVE'),
     (?, ?, ?, 'CUSTODIAL', 'ACTIVE')`,
    [`m7-wa-${suffix}`, buyerA, walletA, `m7-wb-${suffix}`, buyerB, walletB]
  );
  await pool.query("INSERT INTO venues (id,name,location,total_capacity) VALUES (?, 'M7 Venue', 'Hanoi', 1)", [venueId]);
  await pool.query(
    `INSERT INTO events (id,organizer_id,venue_id,name,slug,start_at,end_at,sales_status,event_status)
     VALUES (?, ?, ?, 'M7 Race Event', ?, DATE_ADD(NOW(), INTERVAL 1 DAY), DATE_ADD(NOW(), INTERVAL 2 DAY), 'PRESALE', 'SCHEDULED')`,
    [eventId, organizerId, venueId, `m7-race-${suffix}`]
  );
  await pool.query(
    `INSERT INTO ticket_categories (id,event_id,name,base_price,total_inventory,available_inventory,max_per_order,max_per_user)
     VALUES (?, ?, 'Last Ticket', 100000, 1, 1, 1, 1)`,
    [categoryId, eventId]
  );
  await pool.query(
    `INSERT INTO sales_phases (id,event_id,name,phase_type,starts_at,ends_at,allocation_type,status)
     VALUES (?, ?, 'M7 Active Presale', 'PRESALE', DATE_SUB(NOW(), INTERVAL 1 MINUTE), DATE_ADD(NOW(), INTERVAL 1 HOUR), 'FIRST_COME', 'ACTIVE')`,
    [`m7-sp-${suffix}`, eventId]
  );

  const results = await Promise.allSettled([
    ticketService.purchaseRTB(buyerA, { eventId, categoryId, quantity: 1, paymentMethod: "PAYOS" }),
    ticketService.purchaseRTB(buyerB, { eventId, categoryId, quantity: 1, paymentMethod: "PAYOS" }),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);

  const [[inventory]] = await pool.query("SELECT available_inventory FROM ticket_categories WHERE id = ?", [categoryId]);
  const [[orders]] = await pool.query("SELECT COUNT(*) count FROM orders WHERE event_id = ?", [eventId]);
  const [[quantity]] = await pool.query(
    "SELECT COALESCE(SUM(oi.quantity),0) quantity FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.event_id = ?",
    [eventId]
  );
  assert.equal(Number(inventory.available_inventory), 0);
  assert.equal(Number(orders.count), 1);
  assert.equal(Number(quantity.quantity), 1);
});
