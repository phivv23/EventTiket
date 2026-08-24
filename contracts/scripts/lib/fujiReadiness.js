const fs = require("node:fs");
const path = require("node:path");
const { ethers } = require("ethers");
const { verifyReleaseManifest } = require("./releaseManifest");

const HARDHAT_TEST_ADDRESSES = new Set([
  "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266",
  "0x70997970c51812dc3a010c7d01b50e0d17dc79c8",
  "0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc",
  "0x90f79bf6eb2c4f870365e785982e1f101e93b906",
  "0x15d34aaf54267db7d7c367839aaf71a00a2c6a65",
  "0x9965507d1a55bcc2695c58ba16fb37d819b0a4dc",
  "0x976ea74026e726554db657fa54763abd0c3a0aa9",
  "0x14dc79964da2c08b23698b3d3cc7ca32193d9955",
  "0x23618e81e3f5cdf7f54c3d65f7fbc0abf5b21e8f",
  "0xa0ee7a142d267c1f36714e4a8f75612f20a79720",
  "0xbcd4042de499d14e55001ccbb24a551f3b954096",
  "0x71be63f3384f5fb98995898a86b02fb2426c5788",
  "0xfabb0ac9d68b0b445fb7357272ff202c5651694a",
  "0x1cbd3b2770909d4e10f157cabc84c7264073c9ec",
  "0xdf3e18d64bc6a983f673ab319ccae4f1a57c7097",
  "0xcd3b766ccdd6ae721141f452c550ca635964ce71",
  "0x2546bcd3c84621e976d8185a91a922ae77ecec30",
  "0xbda5747bfd65f08deb54cb465eb87d40e51b197e",
  "0xdd2fd4581271e230360230f9337d5c0430bf44c0",
  "0x8626f6940e2eb28930efb4cef49b2d1f2c9c1199",
]);

function assertSafeFujiDeployer({ privateKey, chainId, balanceWei, minBalanceWei = ethers.parseEther("0.05") }) {
  let wallet;
  try {
    wallet = new ethers.Wallet(privateKey);
  } catch (_) {
    throw new Error("Fuji deployer private key is invalid");
  }
  if (HARDHAT_TEST_ADDRESSES.has(wallet.address.toLowerCase())) {
    throw new Error("Refusing to use a public Hardhat development key on Fuji");
  }
  if (Number(chainId) !== 43113) throw new Error("Fuji deployment must use chain ID 43113");
  if (BigInt(balanceWei) < BigInt(minBalanceWei)) throw new Error("Fuji deployer balance is below the configured minimum");
  return { address: wallet.address, balanceWei: BigInt(balanceWei) };
}

function createTestnetWalletFile(target, options = {}) {
  const wallet = options.wallet || ethers.Wallet.createRandom();
  const absolutePath = path.resolve(target);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  const content = [
    "APP_MODE=pilot",
    "BLOCKCHAIN_RPC_URL=https://api.avax-test.network/ext/bc/C/rpc",
    "CHAIN_ID=43113",
    "BLOCKCHAIN_CONFIRMATIONS=2",
    "RELAYER_SIGNER_MODE=local",
    `RELAYER_SIGNER_ADDRESS=${wallet.address}`,
    `RELAYER_PRIVATE_KEY=${wallet.privateKey}`,
    "",
  ].join("\n");
  try {
    fs.writeFileSync(absolutePath, content, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code === "EEXIST") throw new Error(`Fuji wallet file already exists: ${absolutePath}`);
    throw error;
  }
  return { address: wallet.address, path: absolutePath };
}

async function verifyFujiRelease({ manifest, provider, hasRole }) {
  verifyReleaseManifest(manifest);
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== 43113 || Number(manifest.chainId) !== 43113 || manifest.network !== "fuji") {
    throw new Error("Release manifest is not bound to Avalanche Fuji chain ID 43113");
  }
  for (const [name, deployment] of Object.entries(manifest.contracts || {})) {
    const code = await provider.getCode(deployment.address);
    if (!code || code === "0x" || ethers.keccak256(code).toLowerCase() !== deployment.runtimeCodeHash.toLowerCase()) {
      throw new Error(`${name} live bytecode does not match the release manifest`);
    }
  }
  const checkRole = hasRole || (async (contractName, roleName, address) => {
    const deployment = manifest.contracts[contractName];
    const contract = new ethers.Contract(deployment.address, ["function hasRole(bytes32 role,address account) view returns (bool)"], provider);
    const role = roleName === "DEFAULT_ADMIN_ROLE" ? ethers.ZeroHash : ethers.keccak256(ethers.toUtf8Bytes(roleName));
    return contract.hasRole(role, address);
  });
  for (const contractName of Object.keys(manifest.contracts || {})) {
    if (manifest.roles?.defaultAdmin && !await checkRole(contractName, "DEFAULT_ADMIN_ROLE", manifest.roles.defaultAdmin)) {
      throw new Error(`${contractName} default admin role does not match the release manifest`);
    }
  }
  for (const [contractName, roles] of Object.entries(manifest.roles || {})) {
    if (contractName === "defaultAdmin") continue;
    if (!manifest.contracts[contractName]) throw new Error(`Role manifest references unknown contract ${contractName}`);
    for (const [roleName, addresses] of Object.entries(roles || {})) {
      for (const address of addresses) {
        if (!await checkRole(contractName, roleName, address)) throw new Error(`${contractName} ${roleName} role is missing for ${address}`);
      }
    }
  }
  return { releaseId: manifest.releaseId, contractCount: Object.keys(manifest.contracts || {}).length };
}

module.exports = { HARDHAT_TEST_ADDRESSES, assertSafeFujiDeployer, createTestnetWalletFile, verifyFujiRelease };
