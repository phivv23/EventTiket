process.env.PROCESS_ROLE = "reconciliation";
const reconciliationService = require("./services/reconciliation.service");
const { ChainReconciliationService } = require("./services/chainReconciliation.service");
const { provider } = require("./config/blockchain");
const pool = require("./config/database");
const logger = require("./utils/logger");
const resaleSettlementService = require("./services/resale-settlement.service");

const intervalMs = Math.max(60000, Number(process.env.RECONCILIATION_INTERVAL_MS || 86400000));
let timer;
let running = false;

async function runOnce() {
  if (running) return;
  running = true;
  try {
    const resaleExpiry = await resaleSettlementService.expireReservations();
    const [commercial, blockchain] = await Promise.all([
      reconciliationService.run(),
      new ChainReconciliationService({ provider }).run(),
    ]);
    const summary = { resaleExpiry, commercial, blockchain };
    logger.info(`[Reconciliation] completed: ${JSON.stringify(summary)}`);
  } catch (error) {
    logger.error(`[Reconciliation] failed: ${error.message}`);
  } finally {
    running = false;
  }
}

async function shutdown() {
  if (timer) clearInterval(timer);
  await pool.end();
  process.exit(0);
}

runOnce();
timer = setInterval(runOnce, intervalMs);
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
