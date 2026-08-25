const { ethers } = require("ethers");
const { provider, getRelayerSigner } = require("../config/blockchain");
const { createContracts } = require("./contracts");
const { validateRuntimeConfig } = require("../config/runtime");
const { loadDeploymentManifest } = require("../services/deploymentManifest.service");
const { BlockchainGuardService } = require("../services/blockchainGuard.service");
const { BlockchainDeliveryService } = require("../services/blockchainDelivery.service");
const { buildOperationKey } = require("../domain/chainDelivery");

function encodeId(value) {
  const text = String(value);
  return text.length <= 31 ? ethers.encodeBytes32String(text) : ethers.keccak256(ethers.toUtf8Bytes(text));
}

function asTicketHash(value) {
  return /^0x[0-9a-f]{64}$/i.test(String(value)) ? value : ethers.keccak256(ethers.toUtf8Bytes(String(value)));
}

function calldataHash(values) {
  return ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(values, (_, value) => typeof value === "bigint" ? value.toString() : value)));
}

function txOverrides(nonce, fees, gasLimit) {
  return { nonce, ...fees, ...(gasLimit ? { gasLimit } : {}) };
}

function parsedEvent(contract, receipt, name) {
  for (const log of receipt.logs || []) {
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === name) return parsed;
    } catch (_) {}
  }
  throw Object.assign(new Error(`Expected ${name} event is missing from receipt`), { code: "CHAIN_EVENT_MISSING" });
}

async function recoveredFromEvent(contract, filter, fromBlock, result) {
  const events = await contract.queryFilter(filter, Number(fromBlock || 0), "latest");
  const event = events.at(-1);
  if (!event) return null;
  const receipt = await provider.getTransactionReceipt(event.transactionHash);
  return receipt ? { receipt, txHash: event.transactionHash, result: result(event) } : null;
}

class BlockchainRelayer {
  async initialize() {
    if (this.initialized) return this.initialized;
    this.initialized = (async () => {
      const runtime = validateRuntimeConfig(process.env);
      const signer = await getRelayerSigner();
      const manifest = loadDeploymentManifest(runtime.deploymentManifestPath, runtime.expectedReleaseId);
      const addresses = {
        ticketRight: manifest.contracts.TicketRight.address,
        ticketMarketplace: manifest.contracts.TicketMarketplace.address,
        ticketRegistry: manifest.contracts.TicketRegistry.address,
      };
      const contracts = createContracts(signer, addresses);
      const guard = new BlockchainGuardService({
        provider, signer, manifest,
        expectedChainId: Number(process.env.CHAIN_ID),
        expectedReleaseId: runtime.expectedReleaseId,
        minBalanceWei: runtime.relayerMinBalanceWei,
        expectedContracts: {
          TicketRight: process.env.TICKET_RIGHT_CONTRACT_ADDRESS,
          TicketMarketplace: process.env.TICKET_MARKETPLACE_CONTRACT_ADDRESS,
          TicketRegistry: process.env.TICKET_REGISTRY_CONTRACT_ADDRESS,
        },
      });
      const delivery = new BlockchainDeliveryService({
        provider, signer, guard,
        requiredConfirmations: runtime.blockchainConfirmations,
        replacementAfterMs: runtime.blockchainReplacementAfterMs,
        timeoutMs: runtime.blockchainTxTimeoutMs,
        maxFeeCap: ethers.parseUnits(String(runtime.blockchainMaxFeeGwei), "gwei"),
        priorityFeeCap: ethers.parseUnits(String(runtime.blockchainMaxPriorityFeeGwei), "gwei"),
      });
      return { runtime, manifest, signer, delivery, ...contracts };
    })();
    return this.initialized;
  }

  async executeOperation({ contractName, eventKey, outboxEventId, actionType, entityType, entityId, args, estimateGas, submit, recover, parseReceipt }) {
    if (!eventKey) throw new Error("eventKey is required for durable blockchain delivery");
    const { delivery } = await this.initialize();
    return delivery.executeOperation({
      eventKey, outboxEventId, actionType, entityType, entityId,
      operationKey: buildOperationKey(eventKey),
      calldataHash: calldataHash(args),
      contractName, estimateGas, submit, recover, parseReceipt,
    });
  }

  async mintRTBOnChain(toAddress, eventId, categoryId, originalPrice, expiresAt, context = {}) {
    const { ticketRightContract: contract, manifest } = await this.initialize();
    const eventBytes = encodeId(eventId);
    const categoryBytes = encodeId(categoryId);
    const price = ethers.parseUnits(String(originalPrice || 0), 12);
    const expiration = Math.floor(new Date(expiresAt).getTime() / 1000);
    const uri = `https://api.vietticket.vn/metadata/rtb/${eventId}`;
    const operationKey = buildOperationKey(context.eventKey);
    return this.executeOperation({
      contractName: "TicketRight", ...context, actionType: "MINT_RTB", entityType: "RTB",
      args: [operationKey, toAddress, eventBytes, categoryBytes, price, expiration, uri],
      estimateGas: () => contract.mintRTBWithOperationKey.estimateGas(operationKey, toAddress, eventBytes, categoryBytes, price, expiration, uri),
      submit: ({ nonce, fees, gasLimit }) => contract.mintRTBWithOperationKey(operationKey, toAddress, eventBytes, categoryBytes, price, expiration, uri, txOverrides(nonce, fees, gasLimit)),
      recover: async () => {
        const tokenId = await contract.tokenByOperationKey(operationKey);
        if (tokenId === 0n) return null;
        return recoveredFromEvent(contract, contract.filters.RTBMintedForOperation(operationKey), manifest.contracts.TicketRight.deploymentBlock, () => ({ tokenId: Number(tokenId) }));
      },
      parseReceipt: async (receipt) => ({ tokenId: Number(parsedEvent(contract, receipt, "RTBMintedForOperation").args.tokenId) }),
    });
  }

  async convertRTBToRTTOnChain(rtbTokenId, rttUri = "", context = {}) {
    const { ticketRightContract: contract, manifest } = await this.initialize();
    const uri = rttUri || `https://api.vietticket.vn/metadata/rtt/${rtbTokenId}`;
    return this.executeOperation({
      contractName: "TicketRight", ...context, actionType: "CONVERT_RTB_TO_RTT", entityType: "RTT",
      args: [rtbTokenId, uri],
      estimateGas: () => contract.convertRTBToRTT.estimateGas(rtbTokenId, uri),
      submit: ({ nonce, fees, gasLimit }) => contract.convertRTBToRTT(rtbTokenId, uri, txOverrides(nonce, fees, gasLimit)),
      recover: async () => {
        const rttTokenId = await contract.rtbToRttMapping(rtbTokenId);
        if (rttTokenId === 0n) return null;
        return recoveredFromEvent(contract, contract.filters.RTBConverted(rtbTokenId), manifest.contracts.TicketRight.deploymentBlock, () => ({ rttTokenId: Number(rttTokenId) }));
      },
      parseReceipt: async (receipt) => ({ rttTokenId: Number(parsedEvent(contract, receipt, "RTBConverted").args.rttTokenId) }),
    });
  }

  async transferRTTOnChain(fromAddress, toAddress, tokenId, context = {}) {
    const { ticketRightContract: contract, manifest } = await this.initialize();
    return this.executeOperation({
      contractName: "TicketRight", ...context, actionType: "P2P_TRANSFER", entityType: "RTT",
      args: [fromAddress, toAddress, tokenId],
      estimateGas: () => contract.transferFrom.estimateGas(fromAddress, toAddress, tokenId),
      submit: ({ nonce, fees, gasLimit }) => contract.transferFrom(fromAddress, toAddress, tokenId, txOverrides(nonce, fees, gasLimit)),
      recover: async () => {
        if ((await contract.ownerOf(tokenId)).toLowerCase() !== toAddress.toLowerCase()) return null;
        return recoveredFromEvent(contract, contract.filters.Transfer(fromAddress, toAddress, tokenId), manifest.contracts.TicketRight.deploymentBlock, () => ({}));
      },
      parseReceipt: async (receipt) => { parsedEvent(contract, receipt, "Transfer"); return {}; },
    });
  }

  async executeOperatorSaleOnChain(listingId, buyerAddress, feeAmount = 0, context = {}) {
    const { ticketMarketplaceContract: contract, manifest } = await this.initialize();
    const fee = BigInt(feeAmount || 0);
    return this.executeOperation({
      contractName: "TicketMarketplace", ...context, actionType: "RESALE_OPERATOR_ESCROW", entityType: "LISTING",
      args: [listingId, buyerAddress, fee],
      estimateGas: () => contract.executeOperatorSale.estimateGas(listingId, buyerAddress, fee),
      submit: ({ nonce, fees, gasLimit }) => contract.executeOperatorSale(listingId, buyerAddress, fee, txOverrides(nonce, fees, gasLimit)),
      recover: async () => {
        const listing = await contract.listings(listingId);
        if (listing.isActive) return null;
        return recoveredFromEvent(contract, contract.filters.SaleExecuted(listingId), manifest.contracts.TicketMarketplace.deploymentBlock, (event) => {
          if (event.args.buyer.toLowerCase() !== buyerAddress.toLowerCase()) throw Object.assign(new Error("Recovered sale buyer mismatch"), { code: "CHAIN_RECOVERY_MISMATCH" });
          return {};
        });
      },
      parseReceipt: async (receipt) => { parsedEvent(contract, receipt, "SaleExecuted"); return {}; },
    });
  }

  async operatorListAssetOnChain(sellerAddress, tokenId, listingPrice, maxMultiplierBps, context = {}) {
    const { ticketMarketplaceContract: contract, manifest } = await this.initialize();
    const price = ethers.parseUnits(String(listingPrice), 12);
    const multiplier = BigInt(maxMultiplierBps);
    return this.executeOperation({
      contractName: "TicketMarketplace", ...context, actionType: "RESALE_LIST", entityType: "LISTING",
      args: [sellerAddress, tokenId, price, multiplier],
      estimateGas: () => contract.operatorListAsset.estimateGas(sellerAddress, tokenId, price, multiplier),
      submit: ({ nonce, fees, gasLimit }) => contract.operatorListAsset(sellerAddress, tokenId, price, multiplier, txOverrides(nonce, fees, gasLimit)),
      recover: async () => {
        const chainListingId = await contract.activeListingByTokenId(tokenId);
        if (chainListingId === 0n) return null;
        return recoveredFromEvent(contract, contract.filters.Listed(chainListingId, tokenId), manifest.contracts.TicketMarketplace.deploymentBlock, (event) => {
          if (event.args.seller.toLowerCase() !== sellerAddress.toLowerCase()) throw Object.assign(new Error("Recovered listing seller mismatch"), { code: "CHAIN_RECOVERY_MISMATCH" });
          return { chainListingId: Number(chainListingId) };
        });
      },
      parseReceipt: async (receipt) => ({ chainListingId: Number(parsedEvent(contract, receipt, "Listed").args.listingId) }),
    });
  }

  async cancelMarketplaceListingOnChain(chainListingId, context = {}) {
    const { ticketMarketplaceContract: contract, manifest } = await this.initialize();
    return this.executeOperation({
      contractName: "TicketMarketplace", ...context, actionType: "RESALE_CANCEL", entityType: "LISTING",
      args: [chainListingId],
      estimateGas: () => contract.cancelListing.estimateGas(chainListingId),
      submit: ({ nonce, fees, gasLimit }) => contract.cancelListing(chainListingId, txOverrides(nonce, fees, gasLimit)),
      recover: async () => {
        const listing = await contract.listings(chainListingId);
        if (listing.isActive) return null;
        return recoveredFromEvent(contract, contract.filters.ListingCancelled(chainListingId), manifest.contracts.TicketMarketplace.deploymentBlock, () => ({}));
      },
      parseReceipt: async (receipt) => { parsedEvent(contract, receipt, "ListingCancelled"); return {}; },
    });
  }

  async registerTicketOnChain(ticketHash, eventId, rttTokenId, context = {}) {
    const { ticketRegistryContract: contract, manifest } = await this.initialize();
    const hash = asTicketHash(ticketHash);
    const eventBytes = encodeId(eventId);
    return this.executeOperation({
      contractName: "TicketRegistry", ...context, actionType: "REGISTER_TICKET", entityType: "TICKET",
      args: [hash, eventBytes, rttTokenId],
      estimateGas: () => contract.registerTicket.estimateGas(hash, eventBytes, rttTokenId || 0),
      submit: ({ nonce, fees, gasLimit }) => contract.registerTicket(hash, eventBytes, rttTokenId || 0, txOverrides(nonce, fees, gasLimit)),
      recover: async () => Number(await contract.getTicketStatus(hash)) === 1
        ? recoveredFromEvent(contract, contract.filters.TicketRegistered(hash, eventBytes), manifest.contracts.TicketRegistry.deploymentBlock, (event) => {
          if (BigInt(event.args.rttTokenId) !== BigInt(rttTokenId || 0)) throw Object.assign(new Error("Recovered ticket assignment mismatch"), { code: "CHAIN_RECOVERY_MISMATCH" });
          return {};
        }) : null,
      parseReceipt: async (receipt) => { parsedEvent(contract, receipt, "TicketRegistered"); return {}; },
    });
  }

  async markTicketUsedOnChain(ticketHash, context = {}) {
    const { ticketRegistryContract: contract, manifest } = await this.initialize();
    const hash = asTicketHash(ticketHash);
    return this.executeOperation({
      contractName: "TicketRegistry", ...context, actionType: "MARK_USED", entityType: "TICKET",
      args: [hash],
      estimateGas: () => contract.markTicketUsed.estimateGas(hash),
      submit: ({ nonce, fees, gasLimit }) => contract.markTicketUsed(hash, txOverrides(nonce, fees, gasLimit)),
      recover: async () => Number(await contract.getTicketStatus(hash)) === 2
        ? recoveredFromEvent(contract, contract.filters.TicketCheckedIn(hash), manifest.contracts.TicketRegistry.deploymentBlock, () => ({})) : null,
      parseReceipt: async (receipt) => { parsedEvent(contract, receipt, "TicketCheckedIn"); return {}; },
    });
  }
}

module.exports = new BlockchainRelayer();
