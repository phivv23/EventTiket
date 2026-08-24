const { ethers } = require("ethers");
require("dotenv").config();

const rpcUrl = process.env.BLOCKCHAIN_RPC_URL || "http://127.0.0.1:8545";
const provider = new ethers.JsonRpcProvider(rpcUrl);

async function getRelayerSigner(env = process.env) {
  const mode = env.RELAYER_SIGNER_MODE || "local";
  if (mode === "rpc") {
    if (!env.RELAYER_SIGNER_RPC_URL || !env.RELAYER_SIGNER_ADDRESS) {
      throw new Error("Managed RPC signer URL and address are required");
    }
    const signerProvider = new ethers.JsonRpcProvider(env.RELAYER_SIGNER_RPC_URL);
    const [readNetwork, signerNetwork] = await Promise.all([provider.getNetwork(), signerProvider.getNetwork()]);
    if (readNetwork.chainId !== signerNetwork.chainId) throw new Error("Managed signer is connected to the wrong chain");
    const signer = await signerProvider.getSigner(env.RELAYER_SIGNER_ADDRESS);
    const actualAddress = await signer.getAddress();
    if (actualAddress.toLowerCase() !== env.RELAYER_SIGNER_ADDRESS.toLowerCase()) {
      throw new Error("Managed signer returned an unexpected address");
    }
    return signer;
  }
  const privateKey = env.RELAYER_PRIVATE_KEY || (env.APP_MODE === "development"
    ? "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
    : null);
  if (!privateKey) throw new Error("RELAYER_PRIVATE_KEY is required for local signer mode");
  return new ethers.Wallet(privateKey, provider);
}

module.exports = {
  provider,
  getRelayerSigner,
  contractAddresses: {
    ticketRight: process.env.TICKET_RIGHT_CONTRACT_ADDRESS || "",
    ticketMarketplace: process.env.TICKET_MARKETPLACE_CONTRACT_ADDRESS || "",
    ticketRegistry: process.env.TICKET_REGISTRY_CONTRACT_ADDRESS || "",
  },
};
