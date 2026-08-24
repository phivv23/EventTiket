const { ethers } = require("ethers");
const pool = require("../config/database");
const { createHttpError } = require("../utils/httpError");

class BlockchainGuardService {
  constructor(options = {}) {
    this.pool = options.pool || pool;
    this.provider = options.provider;
    this.signer = options.signer;
    this.manifest = options.manifest;
    this.expectedChainId = Number(options.expectedChainId);
    this.expectedReleaseId = options.expectedReleaseId || this.manifest?.releaseId;
    this.minBalanceWei = BigInt(options.minBalanceWei || 0);
    this.expectedContracts = options.expectedContracts || {};
  }

  async getCircuit() {
    const [rows] = await this.pool.query(
      "SELECT state, reason_code, retry_at FROM blockchain_circuit_breakers WHERE chain_id = ?",
      [this.expectedChainId]
    );
    return rows[0] || null;
  }

  async openCircuit(reasonCode, error) {
    const message = String(error?.message || error || reasonCode).slice(0, 2000);
    await this.pool.query(
      `INSERT INTO blockchain_circuit_breakers
       (chain_id, state, failure_count, reason_code, last_error, opened_at, retry_at)
       VALUES (?, 'OPEN', 1, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL 5 MINUTE))
       ON DUPLICATE KEY UPDATE state = 'OPEN', failure_count = failure_count + 1,
        reason_code = VALUES(reason_code), last_error = VALUES(last_error),
        opened_at = NOW(), retry_at = DATE_ADD(NOW(), INTERVAL 5 MINUTE)`,
      [this.expectedChainId, reasonCode, message]
    );
  }

  async closeCircuit() {
    await this.pool.query(
      `INSERT INTO blockchain_circuit_breakers (chain_id, state, failure_count)
       VALUES (?, 'CLOSED', 0)
       ON DUPLICATE KEY UPDATE state = 'CLOSED', failure_count = 0, reason_code = NULL,
        last_error = NULL, opened_at = NULL, retry_at = NULL`,
      [this.expectedChainId]
    );
  }

  async assertReady(contractName) {
    const circuit = await this.getCircuit();
    if (circuit?.state === "OPEN" && circuit.retry_at && new Date(circuit.retry_at).getTime() > Date.now()) {
      throw createHttpError(503, `Blockchain circuit is open: ${circuit.reason_code || "UNKNOWN"}`, "BLOCKCHAIN_CIRCUIT_OPEN");
    }
    if (!this.provider || !this.signer || !this.manifest) {
      throw createHttpError(503, "Blockchain delivery dependencies are not configured", "BLOCKCHAIN_NOT_CONFIGURED");
    }
    if (this.manifest.releaseId !== this.expectedReleaseId) {
      await this.openCircuit("RELEASE_MISMATCH", "Deployment release ID mismatch");
      throw createHttpError(503, "Deployment release ID mismatch", "RELEASE_MISMATCH");
    }
    const network = await this.provider.getNetwork();
    const actualChainId = Number(network.chainId);
    if (actualChainId !== this.expectedChainId || Number(this.manifest.chainId) !== this.expectedChainId) {
      await this.openCircuit("CHAIN_MISMATCH", `Expected ${this.expectedChainId}, received ${actualChainId}`);
      throw createHttpError(503, "Blockchain chain mismatch", "CHAIN_MISMATCH");
    }
    const contract = this.manifest.contracts?.[contractName];
    if (!contract?.address || !contract.runtimeCodeHash) {
      await this.openCircuit("CONTRACT_MANIFEST_MISSING", `Missing ${contractName} manifest entry`);
      throw createHttpError(503, "Blockchain contract manifest is incomplete", "CONTRACT_MANIFEST_MISSING");
    }
    const configuredAddress = this.expectedContracts[contractName];
    if (configuredAddress && (!ethers.isAddress(configuredAddress) || configuredAddress.toLowerCase() !== contract.address.toLowerCase())) {
      await this.openCircuit("CONTRACT_ADDRESS_MISMATCH", `${contractName} configured address does not match release manifest`);
      throw createHttpError(503, "Blockchain contract address mismatch", "CONTRACT_ADDRESS_MISMATCH");
    }
    const code = await this.provider.getCode(contract.address);
    const codeHash = code && code !== "0x" ? ethers.keccak256(code) : null;
    if (!codeHash || codeHash.toLowerCase() !== contract.runtimeCodeHash.toLowerCase()) {
      await this.openCircuit("CONTRACT_CODE_MISMATCH", `${contractName} runtime code hash mismatch`);
      throw createHttpError(503, "Blockchain contract code mismatch", "CONTRACT_CODE_MISMATCH");
    }
    const relayerAddress = await this.signer.getAddress();
    const balance = await this.provider.getBalance(relayerAddress);
    if (BigInt(balance) < this.minBalanceWei) {
      await this.openCircuit("RELAYER_LOW_BALANCE", "Relayer balance is below the configured minimum");
      throw createHttpError(503, "Blockchain relayer balance is too low", "RELAYER_LOW_BALANCE");
    }
    await this.closeCircuit();
    return {
      chainId: actualChainId,
      releaseId: this.manifest.releaseId,
      contractAddress: contract.address,
      relayerAddress,
      balance: BigInt(balance),
    };
  }
}

module.exports = { BlockchainGuardService };
