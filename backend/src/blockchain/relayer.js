const { ethers } = require("ethers");
const { provider, relayerWallet, ticketRightContract, ticketMarketplaceContract, ticketRegistryContract } = require("./contracts");
const pool = require("../config/database");
const logger = require("../utils/logger");
const { validateRuntimeConfig } = require("../config/runtime");
const runtime = validateRuntimeConfig(process.env);

function requireContract(contract, name) {
  if (contract) return true;
  if (!runtime.allowMocks) throw new Error(`${name} contract is not configured`);
  return false;
}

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
    if (!requireContract(ticketRightContract, "TicketRight")) {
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

      const receipt = await tx.wait(runtime.blockchainConfirmations);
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
      throw err;
    }
  }

  /**
   * Register ticket in TicketRegistry on-chain
   */
  async registerTicketOnChain(ticketHash, eventId, rttTokenId) {
    if (!requireContract(ticketRegistryContract, "TicketRegistry")) {
      return { txHash: "0xmock_reg_" + Date.now() };
    }

    try {
      const eventIdBytes32 = ethers.encodeBytes32String(eventId.slice(0, 31));
      const safeHashBytes32 = ticketHash.startsWith("0x") && ticketHash.length === 66
        ? ticketHash
        : ethers.keccak256(ethers.toUtf8Bytes(ticketHash));
      const feeData = await this.getOptimalFeeData();

      const tx = await ticketRegistryContract.registerTicket(safeHashBytes32, eventIdBytes32, rttTokenId || 0, { ...feeData });
      const receipt = await tx.wait(runtime.blockchainConfirmations);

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
      throw err;
    }
  }

  /**
   * Mark ticket as USED in TicketRegistry on-chain
   */
  async markTicketUsedOnChain(ticketHash) {
    if (!requireContract(ticketRegistryContract, "TicketRegistry")) {
      return { txHash: "0xmock_used_" + Date.now() };
    }

    try {
      const safeHashBytes32 = ticketHash.startsWith("0x") && ticketHash.length === 66
        ? ticketHash
        : ethers.keccak256(ethers.toUtf8Bytes(ticketHash));
      const feeData = await this.getOptimalFeeData();

      const tx = await ticketRegistryContract.markTicketUsed(safeHashBytes32, { ...feeData });
      const receipt = await tx.wait(runtime.blockchainConfirmations);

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
      throw err;
    }
  }

  /**
   * Convert RTB to RTT on-chain (Burns RTB, Mints RTT)
   */
  async convertRTBToRTTOnChain(rtbTokenId, rttUri = "") {
    if (!requireContract(ticketRightContract, "TicketRight")) {
      const mockRttTokenId = Math.floor(200000 + Math.random() * 800000);
      return { txHash: "0xmock_convert_" + Date.now(), rttTokenId: mockRttTokenId };
    }

    try {
      const feeData = await this.getOptimalFeeData();
      const tx = await ticketRightContract.convertRTBToRTT(
        rtbTokenId,
        rttUri || `https://api.vietticket.vn/metadata/rtt/${rtbTokenId}`,
        { ...feeData }
      );
      const receipt = await tx.wait(runtime.blockchainConfirmations);

      let rttTokenId = Number(rtbTokenId) + 1000;
      for (const log of receipt.logs) {
        try {
          const parsed = ticketRightContract.interface.parseLog(log);
          if (parsed && parsed.name === "RTTMinted") {
            rttTokenId = Number(parsed.args.tokenId);
            break;
          }
        } catch (_) {}
      }

      try {
        await pool.query(
          `INSERT INTO blockchain_transactions (id, tx_hash, action_type, entity_type, entity_id, chain_id, status, gas_used, confirmed_at)
           VALUES (UUID(), ?, 'CONVERT_RTB_TO_RTT', 'RTT', ?, 31337, 'CONFIRMED', ?, NOW())`,
          [receipt.hash, String(rttTokenId), Number(receipt.gasUsed || 0)]
        );
      } catch (_) {}

      logger.info(`[BlockchainRelayer] Converted RTB #${rtbTokenId} -> RTT #${rttTokenId} (TX: ${receipt.hash})`);
      return { txHash: receipt.hash, rttTokenId };
    } catch (err) {
      logger.error("[BlockchainRelayer] Error converting RTB to RTT on-chain: " + err.message);
      throw err;
    }
  }

  /**
   * Transfer RTT token on-chain (P2P Gift / Transfer)
   */
  async transferRTTOnChain(fromAddress, toAddress, tokenId) {
    if (!requireContract(ticketRightContract, "TicketRight")) {
      return { txHash: "0xmock_p2p_" + Date.now() };
    }

    try {
      const feeData = await this.getOptimalFeeData();
      const tx = await ticketRightContract.transferFrom(fromAddress, toAddress, tokenId, { ...feeData });
      const receipt = await tx.wait(runtime.blockchainConfirmations);

      try {
        await pool.query(
          `INSERT INTO blockchain_transactions (id, tx_hash, action_type, entity_type, entity_id, chain_id, status, gas_used, confirmed_at)
           VALUES (UUID(), ?, 'P2P_TRANSFER', 'RTT', ?, 31337, 'CONFIRMED', ?, NOW())`,
          [receipt.hash, String(tokenId), Number(receipt.gasUsed || 0)]
        );
      } catch (_) {}

      logger.info(`[BlockchainRelayer] Transferred RTT #${tokenId} from ${fromAddress} to ${toAddress} (TX: ${receipt.hash})`);
      return { txHash: receipt.hash };
    } catch (err) {
      logger.error("[BlockchainRelayer] Error transferring RTT on-chain: " + err.message);
      throw err;
    }
  }

  /**
   * Execute Operator Sale on-chain (Marketplace Operator Escrow)
   */
  async executeOperatorSaleOnChain(listingId, buyerAddress, feeAmount = 0) {
    if (!requireContract(ticketMarketplaceContract, "TicketMarketplace")) {
      return { txHash: "0xmock_escrow_" + Date.now() };
    }

    try {
      const feeData = await this.getOptimalFeeData();
      const feeInWei = ethers.parseUnits(String(feeAmount || 0), "wei");
      const tx = await ticketMarketplaceContract.executeOperatorSale(listingId, buyerAddress, feeInWei, { ...feeData });
      const receipt = await tx.wait(runtime.blockchainConfirmations);

      try {
        await pool.query(
          `INSERT INTO blockchain_transactions (id, tx_hash, action_type, entity_type, entity_id, chain_id, status, gas_used, confirmed_at)
           VALUES (UUID(), ?, 'RESALE_OPERATOR_ESCROW', 'LISTING', ?, 31337, 'CONFIRMED', ?, NOW())`,
          [receipt.hash, String(listingId), Number(receipt.gasUsed || 0)]
        );
      } catch (_) {}

      logger.info(`[BlockchainRelayer] Executed Operator Resale for Listing #${listingId} -> Buyer ${buyerAddress} (TX: ${receipt.hash})`);
      return { txHash: receipt.hash };
    } catch (err) {
      logger.error("[BlockchainRelayer] Error executing operator sale on-chain: " + err.message);
      throw err;
    }
  }
}

module.exports = new BlockchainRelayer();
