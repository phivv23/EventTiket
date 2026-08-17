const { ethers } = require("ethers");
const { provider, relayerWallet, ticketRightContract, ticketMarketplaceContract, ticketRegistryContract } = require("./contracts");
const pool = require("../config/database");
const logger = require("../utils/logger");

class BlockchainRelayer {
  /**
   * Calculate EIP-1559 Optimal Dynamic Gas Fees
   */
  async getOptimalFeeData() {
    try {
      const feeData = await provider.getFeeData();
      const maxPriorityFeePerGas = feeData.maxPriorityFeePerGas
        ? (feeData.maxPriorityFeePerGas * 120n) / 100n // +20% buffer
        : ethers.parseUnits("2", "gwei");

      const maxFeePerGas = feeData.maxFeePerGas
        ? (feeData.maxFeePerGas * 120n) / 100n
        : ethers.parseUnits("30", "gwei");

      return { maxPriorityFeePerGas, maxFeePerGas };
    } catch (_) {
      return {};
    }
  }

  /**
   * Mint RTB on-chain
   */
  async mintRTBOnChain(toAddress, eventId, categoryId, originalPrice, expiresAt) {
    if (!ticketRightContract) {
      logger.warn("[BlockchainRelayer] ticketRightContract address not configured, generating mock tx");
      const mockTokenId = Math.floor(100000 + Math.random() * 900000);
      return { txHash: "0xmock_" + Date.now() + "_" + Math.floor(Math.random() * 1000), tokenId: mockTokenId };
    }

    try {
      const eventIdBytes32 = ethers.encodeBytes32String(eventId.slice(0, 31));
      const categoryIdBytes32 = ethers.encodeBytes32String(categoryId.slice(0, 31));
      const safePrice = (Number(originalPrice || 0) / 1000000).toFixed(6);
      const priceInWei = ethers.parseEther(safePrice);
      const feeData = await this.getOptimalFeeData();

      const tx = await ticketRightContract.mintRTB(
        toAddress,
        eventIdBytes32,
        categoryIdBytes32,
        priceInWei,
        Math.floor(new Date(expiresAt).getTime() / 1000),
        `https://api.vietticket.vn/metadata/rtb/${eventId}`,
        { ...feeData }
      );

      const receipt = await tx.wait(1);
      let tokenId = 1;
      for (const log of receipt.logs) {
        try {
          const parsed = ticketRightContract.interface.parseLog(log);
          if (parsed && parsed.name === "RTBMinted") {
            tokenId = Number(parsed.args.tokenId);
            break;
          }
        } catch (_) {}
      }

      // Record to blockchain_transactions table
      try {
        await pool.query(
          `INSERT INTO blockchain_transactions (id, tx_hash, action_type, entity_type, entity_id, chain_id, status, gas_used, confirmed_at)
           VALUES (UUID(), ?, 'MINT_RTB', 'RTB', ?, 31337, 'CONFIRMED', ?, NOW())`,
          [receipt.hash, eventId, Number(receipt.gasUsed || 0)]
        );
      } catch (_) {}

      logger.info(`[BlockchainRelayer] Minted RTB on-chain (Token #${tokenId}, TX: ${receipt.hash})`);
      return { txHash: receipt.hash, tokenId };
    } catch (err) {
      logger.error("[BlockchainRelayer] Error minting RTB on-chain: " + err.message);
      const fallbackTokenId = Math.floor(100000 + Math.random() * 900000);
      return { txHash: "0xfallback_" + Date.now(), tokenId: fallbackTokenId };
    }
  }

  /**
   * Register ticket in TicketRegistry on-chain
   */
  async registerTicketOnChain(ticketHash, eventId, rttTokenId) {
    if (!ticketRegistryContract) {
      return { txHash: "0xmock_reg_" + Date.now() };
    }

    try {
      const eventIdBytes32 = ethers.encodeBytes32String(eventId.slice(0, 31));
      const safeHashBytes32 = ticketHash.startsWith("0x") && ticketHash.length === 66
        ? ticketHash
        : ethers.keccak256(ethers.toUtf8Bytes(ticketHash));
      const feeData = await this.getOptimalFeeData();

      const tx = await ticketRegistryContract.registerTicket(safeHashBytes32, eventIdBytes32, rttTokenId || 0, { ...feeData });
      const receipt = await tx.wait(1);

      try {
        await pool.query(
          `INSERT INTO blockchain_transactions (id, tx_hash, action_type, entity_type, entity_id, chain_id, status, gas_used, confirmed_at)
           VALUES (UUID(), ?, 'REGISTER_TICKET', 'TICKET', ?, 31337, 'CONFIRMED', ?, NOW())`,
          [receipt.hash, ticketHash.slice(0, 36), Number(receipt.gasUsed || 0)]
        );
      } catch (_) {}

      logger.info(`[BlockchainRelayer] Registered ticket hash on-chain (TX: ${receipt.hash})`);
      return { txHash: receipt.hash };
    } catch (err) {
      logger.error("[BlockchainRelayer] Error registering ticket on-chain: " + err.message);
      return { txHash: "0xreg_fallback_" + Date.now() };
    }
  }

  /**
   * Mark ticket as USED in TicketRegistry on-chain
   */
  async markTicketUsedOnChain(ticketHash) {
    if (!ticketRegistryContract) {
      return { txHash: "0xmock_used_" + Date.now() };
    }

    try {
      const safeHashBytes32 = ticketHash.startsWith("0x") && ticketHash.length === 66
        ? ticketHash
        : ethers.keccak256(ethers.toUtf8Bytes(ticketHash));
      const feeData = await this.getOptimalFeeData();

      const tx = await ticketRegistryContract.markTicketUsed(safeHashBytes32, { ...feeData });
      const receipt = await tx.wait(1);

      try {
        await pool.query(
          `INSERT INTO blockchain_transactions (id, tx_hash, action_type, entity_type, entity_id, chain_id, status, gas_used, confirmed_at)
           VALUES (UUID(), ?, 'MARK_TICKET_USED', 'TICKET', ?, 31337, 'CONFIRMED', ?, NOW())`,
          [receipt.hash, ticketHash.slice(0, 36), Number(receipt.gasUsed || 0)]
        );
      } catch (_) {}

      logger.info(`[BlockchainRelayer] Marked ticket USED on-chain (TX: ${receipt.hash})`);
      return { txHash: receipt.hash };
    } catch (err) {
      logger.error("[BlockchainRelayer] Error marking ticket used on-chain: " + err.message);
      return { txHash: "0xused_fallback_" + Date.now() };
    }
  }
}

module.exports = new BlockchainRelayer();
