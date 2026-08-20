const { ethers } = require("ethers");
require("dotenv").config();

const rpcUrl = process.env.BLOCKCHAIN_RPC_URL || "http://127.0.0.1:8545";
const provider = new ethers.JsonRpcProvider(rpcUrl);

// Relayer Wallet (Gas Station)
const relayerPrivateKey = process.env.RELAYER_PRIVATE_KEY || (process.env.APP_MODE === "development" ? "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" : null);
if (!relayerPrivateKey) throw new Error("RELAYER_PRIVATE_KEY is required outside development");
const relayerWallet = new ethers.Wallet(relayerPrivateKey, provider);

module.exports = {
  provider,
  relayerWallet,
  contractAddresses: {
    ticketRight: process.env.TICKET_RIGHT_CONTRACT_ADDRESS || "",
    ticketMarketplace: process.env.TICKET_MARKETPLACE_CONTRACT_ADDRESS || "",
    ticketRegistry: process.env.TICKET_REGISTRY_CONTRACT_ADDRESS || "",
  },
};
