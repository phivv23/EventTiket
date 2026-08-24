const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");
const { ethers } = require("ethers");
const { assertSafeFujiDeployer, verifyFujiRelease } = require("./lib/fujiReadiness");

async function main() {
  const envPath = path.resolve(process.env.ENV_FILE || path.resolve(__dirname, "../../.secrets/fuji-relayer.env"));
  if (!fs.existsSync(envPath)) throw new Error(`Fuji credential file does not exist: ${envPath}`);
  const env = { ...process.env, ...dotenv.parse(fs.readFileSync(envPath)) };
  const provider = new ethers.JsonRpcProvider(env.BLOCKCHAIN_RPC_URL);
  const wallet = new ethers.Wallet(env.RELAYER_PRIVATE_KEY);
  const [network, balance] = await Promise.all([provider.getNetwork(), provider.getBalance(wallet.address)]);
  const result = assertSafeFujiDeployer({
    privateKey: env.RELAYER_PRIVATE_KEY,
    chainId: network.chainId,
    balanceWei: balance,
    minBalanceWei: ethers.parseEther(env.FUJI_MIN_DEPLOY_BALANCE_AVAX || "0.05"),
  });
  let release = null;
  const manifestPath = process.env.MANIFEST_PATH || env.DEPLOYMENT_MANIFEST_PATH;
  if (manifestPath) {
    const absoluteManifestPath = path.resolve(manifestPath);
    const manifest = JSON.parse(fs.readFileSync(absoluteManifestPath, "utf8"));
    release = await verifyFujiRelease({ manifest, provider });
  }
  console.log(JSON.stringify({
    ready: true,
    chainId: Number(network.chainId),
    address: result.address,
    balanceAVAX: ethers.formatEther(result.balanceWei),
    credentialPath: envPath,
    release,
  }, null, 2));
}

main().catch((error) => { console.error(`Fuji readiness failed: ${error.message}`); process.exit(1); });
