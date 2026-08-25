const { Worker } = require("bullmq");
const { BLOCKCHAIN_QUEUE_NAME, blockchainQueue, redisConfig } = require("./blockchainQueue.client");
const blockchainRelayer = require("../blockchain/relayer");
const pool = require("../config/database");
const fulfillmentService = require("../services/fulfillment.service");
const resaleSettlementService = require("../services/resale-settlement.service");

async function finalizeWeb2(type, payload, result, outboxEventId) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [outboxResult] = await connection.query(
      "UPDATE outbox_events SET status = 'PROCESSED', processed_at = NOW(), processing_started_at = NULL, last_error = NULL, updated_at = NOW() WHERE id = ? AND status = 'PROCESSING'",
      [outboxEventId]
    );
    if (!outboxResult.affectedRows) {
      const [rows] = await connection.query("SELECT status FROM outbox_events WHERE id = ? FOR UPDATE", [outboxEventId]);
      if (rows[0]?.status === "PROCESSED") { await connection.commit(); return false; }
      throw new Error("Outbox event lost its processing lease before Web2 finalization");
    }

    if (type === "LIST_MARKETPLACE_ASSET") {
      await connection.query(
        `UPDATE listings SET status = 'ACTIVE', pending_action = NULL, chain_listing_id = ?,
         chain_list_tx_hash = ?, chain_listed_at = NOW(), status_version = status_version + 1
         WHERE id = ? AND status = 'PENDING_CHAIN' AND pending_action = 'LISTING'`,
        [result.chainListingId, result.txHash, payload.listingId]
      );
      await connection.query("UPDATE rtts SET status = 'LISTED' WHERE id = ? AND status = 'LISTING_PENDING'", [payload.rttId]);
    } else if (type === "CANCEL_MARKETPLACE_LISTING") {
      await connection.query("UPDATE listings SET status = 'CANCELLED', pending_action = NULL, status_version = status_version + 1 WHERE id = ? AND pending_action = 'CANCEL'", [payload.listingId]);
      await connection.query("UPDATE rtts SET status = 'MINTED' WHERE id = ? AND status = 'LISTED'", [payload.rttId]);
    } else if (type === "MINT_RTB") {
      await connection.query("UPDATE rtbs SET status = 'MINTED', token_id = ?, mint_tx_hash = ? WHERE id = ? AND status <> 'MINTED'", [result.tokenId, result.txHash, payload.rtbId]);
    } else if (type === "CONVERT_RTB_TO_RTT") {
      await connection.query("UPDATE rtts SET token_id = ?, mint_tx_hash = ?, status = 'MINTED' WHERE id = ?", [result.rttTokenId, result.txHash, payload.rttId]);
      await connection.query("UPDATE rtbs SET status = 'BURNED' WHERE id = ?", [payload.rtbId]);
    } else if (type === "TRANSFER_RTT") {
      await connection.query("UPDATE transfers SET tx_hash = ? WHERE asset_id = ? AND tx_hash IS NULL", [result.txHash, payload.rttId]);
      await connection.query("UPDATE rtts SET owner_wallet = pending_owner_wallet, pending_owner_wallet = NULL, status = 'MINTED' WHERE id = ?", [payload.rttId]);
    } else if (type === "EXECUTE_OPERATOR_SALE") {
      await connection.query("UPDATE transfers SET tx_hash = ? WHERE asset_id = ? AND tx_hash IS NULL", [result.txHash, payload.rttId]);
      await connection.query("UPDATE rtts SET owner_wallet = pending_owner_wallet, pending_owner_wallet = NULL, status = 'MINTED' WHERE id = ?", [payload.rttId]);
      await connection.query("UPDATE listings SET status = 'SOLD', pending_action = NULL WHERE id = ? AND status <> 'SOLD'", [payload.listingId]);
      if (payload.resaleOrderId) await resaleSettlementService.finalizeSettlement(connection, payload.resaleOrderId);
    }
    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function processBlockchainJob(job) {
  const { type, payload } = job.data;
  const [rows] = await pool.query("SELECT status, event_key, aggregate_id FROM outbox_events WHERE id = ?", [job.id]);
  if (!rows.length || rows[0].status === "PROCESSED") return { idempotent: true };
  if (rows[0].status !== "PROCESSING") throw new Error("Outbox event is not claimed for processing");
  const context = { eventKey: rows[0].event_key, outboxEventId: String(job.id), entityId: rows[0].aggregate_id };

  let result;
  if (type === "LIST_MARKETPLACE_ASSET") {
    result = await blockchainRelayer.operatorListAssetOnChain(payload.sellerAddress, payload.tokenId, payload.listingPrice, payload.maxMultiplierBps, context);
  } else if (type === "CANCEL_MARKETPLACE_LISTING") {
    result = await blockchainRelayer.cancelMarketplaceListingOnChain(payload.chainListingId, context);
  } else if (type === "MINT_RTB") {
    result = await blockchainRelayer.mintRTBOnChain(payload.toAddress, payload.eventId, payload.categoryId, payload.originalPrice, payload.expiresAt, context);
  } else if (type === "CONVERT_RTB_TO_RTT") {
    if (!payload.rtbTokenId) throw new Error("RTB token ID is required for conversion");
    result = await blockchainRelayer.convertRTBToRTTOnChain(payload.rtbTokenId, "", context);
  } else if (type === "TRANSFER_RTT") {
    if (!payload.tokenId) throw new Error("RTT token ID is required for transfer");
    result = await blockchainRelayer.transferRTTOnChain(payload.fromAddress, payload.toAddress, payload.tokenId, context);
  } else if (type === "EXECUTE_OPERATOR_SALE") {
    result = await blockchainRelayer.executeOperatorSaleOnChain(payload.chainListingId, payload.buyerAddress, payload.feeAmount, context);
  } else if (type === "REGISTER_TICKET") {
    result = await blockchainRelayer.registerTicketOnChain(payload.ticketHash, payload.eventId, payload.rttTokenId, context);
  } else if (type === "MARK_TICKET_USED") {
    result = await blockchainRelayer.markTicketUsedOnChain(payload.ticketHash, context);
  } else {
    throw new Error(`Unsupported blockchain operation: ${type}`);
  }

  const finalized = await finalizeWeb2(type, payload, result, String(job.id));
  if (finalized && type === "MINT_RTB") await fulfillmentService.finalizeOrderForRTB(payload.rtbId);
  return result;
}

function createBlockchainWorker() {
  return new Worker(BLOCKCHAIN_QUEUE_NAME, processBlockchainJob, {
    connection: redisConfig,
    concurrency: Number(process.env.WORKER_CONCURRENCY || 4),
  });
}

const blockchainWorker = process.env.PROCESS_ROLE === "worker" ||
  (!new Set(["pilot", "production"]).has(process.env.APP_MODE) && !process.env.PROCESS_ROLE)
  ? createBlockchainWorker() : null;

if (blockchainWorker) {
  blockchainWorker.on("failed", async (job, err) => {
    if (!job?.id) return;
    const finalAttempt = job.attemptsMade >= Number(job.opts.attempts || 1);
    if (!finalAttempt) {
      await pool.query("UPDATE outbox_events SET last_error = ? WHERE id = ? AND status = 'PROCESSING'", [err.message.slice(0, 2000), job.id]);
      return;
    }
    await pool.query(
      `UPDATE outbox_events SET status = IF(retry_count >= 5, 'FAILED', 'PENDING'), last_error = ?,
       next_retry_at = IF(retry_count >= 5, NULL, DATE_ADD(NOW(), INTERVAL POW(2, LEAST(retry_count, 8)) MINUTE)),
       dead_lettered_at = IF(retry_count >= 5, NOW(), NULL), processing_started_at = NULL
       WHERE id = ? AND status <> 'PROCESSED'`,
      [err.message.slice(0, 2000), job.id]
    );
    if (job.data?.type === "EXECUTE_OPERATOR_SALE" && job.data?.payload?.resaleOrderId) {
      const [outboxRows] = await pool.query("SELECT status FROM outbox_events WHERE id = ?", [job.id]);
      if (outboxRows[0]?.status === "FAILED") {
        await resaleSettlementService.markChainFailure(job.data.payload.resaleOrderId, err.message);
      }
    }
    if (job.data?.type === "LIST_MARKETPLACE_ASSET" || job.data?.type === "CANCEL_MARKETPLACE_LISTING") {
      const [outboxRows] = await pool.query("SELECT status FROM outbox_events WHERE id = ?", [job.id]);
      if (outboxRows[0]?.status === "FAILED") {
        if (job.data.type === "LIST_MARKETPLACE_ASSET") {
          await pool.query("UPDATE listings SET status = 'FAILED', pending_action = NULL WHERE id = ? AND pending_action = 'LISTING'", [job.data.payload.listingId]);
          await pool.query("UPDATE rtts SET status = 'MINTED' WHERE id = ? AND status = 'LISTING_PENDING'", [job.data.payload.rttId]);
        } else {
          await pool.query("UPDATE listings SET status = 'ACTIVE', pending_action = NULL WHERE id = ? AND pending_action = 'CANCEL'", [job.data.payload.listingId]);
        }
      }
    }
  });
}

module.exports = { blockchainQueue, blockchainWorker, createBlockchainWorker, processBlockchainJob, finalizeWeb2 };
