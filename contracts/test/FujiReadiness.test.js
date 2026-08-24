const { expect } = require("chai");
const { ethers } = require("ethers");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  assertSafeFujiDeployer,
  createTestnetWalletFile,
  HARDHAT_TEST_ADDRESSES,
  verifyFujiRelease,
} = require("../scripts/lib/fujiReadiness");
const { buildReleaseManifest } = require("../scripts/lib/releaseManifest");

describe("M3 Fuji readiness", function () {
  it("loads a selected credential file without committing it into Hardhat config", function () {
    const config = fs.readFileSync(path.join(__dirname, "..", "hardhat.config.js"), "utf8");
    expect(config).to.include("process.env.ENV_FILE");
    expect(config).not.to.match(/RELAYER_PRIVATE_KEY\s*=\s*["'][^"']+["']/);
  });

  it("rejects public Hardhat keys, wrong chain and insufficient faucet balance", function () {
    for (const address of HARDHAT_TEST_ADDRESSES) expect(ethers.isAddress(address)).to.equal(true);
    const publicHardhatKey = ethers.HDNodeWallet.fromPhrase(
      "test test test test test test test test test test test junk",
      undefined,
      "m/44'/60'/0'/0/0"
    ).privateKey;
    expect(() => assertSafeFujiDeployer({ privateKey: publicHardhatKey, chainId: 43113, balanceWei: ethers.parseEther("1") })).to.throw("public Hardhat");
    const wallet = ethers.Wallet.createRandom();
    expect(HARDHAT_TEST_ADDRESSES).not.to.include(wallet.address.toLowerCase());
    expect(() => assertSafeFujiDeployer({ privateKey: wallet.privateKey, chainId: 31337, balanceWei: ethers.parseEther("1") })).to.throw("43113");
    expect(() => assertSafeFujiDeployer({ privateKey: wallet.privateKey, chainId: 43113, balanceWei: 0n, minBalanceWei: 1n })).to.throw("balance");
  });

  it("creates a private, ignored env file without printing or overwriting the key", function () {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vietticket-fuji-"));
    const target = path.join(directory, "fuji-relayer.env");
    const wallet = ethers.Wallet.createRandom();
    const result = createTestnetWalletFile(target, { wallet });
    expect(result.address).to.equal(wallet.address);
    const content = fs.readFileSync(target, "utf8");
    expect(content).to.include(`RELAYER_SIGNER_ADDRESS=${wallet.address}`);
    expect(content).to.include("RELAYER_PRIVATE_KEY=");
    expect(result).not.to.have.property("privateKey");
    expect(() => createTestnetWalletFile(target, { wallet })).to.throw("already exists");
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it("verifies manifest digest, Fuji chain, live bytecode and declared roles", async function () {
    const code = "0x6001";
    const address = ethers.Wallet.createRandom().address;
    const provider = {
      getNetwork: async () => ({ chainId: 43113n }),
      getCode: async () => code,
    };
    const manifest = await buildReleaseManifest({
      network: "fuji", chainId: 43113, deployer: address, provider,
      contracts: { TicketRight: { address, abi: [], deploymentBlock: 1, deploymentTxHash: `0x${"1".repeat(64)}` } },
      roles: { defaultAdmin: address, TicketRight: { MINTER_ROLE: [address] } },
      createdAt: "2026-08-25T00:00:00.000Z",
    });
    const verified = await verifyFujiRelease({ manifest, provider, hasRole: async () => true });
    expect(verified.releaseId).to.equal(manifest.releaseId);
    await expect(verifyFujiRelease({
      manifest, provider: { ...provider, getCode: async () => "0x6002" }, hasRole: async () => true,
    })).to.be.rejectedWith("bytecode");
    await expect(verifyFujiRelease({ manifest, provider, hasRole: async () => false })).to.be.rejectedWith("role");
  });
});
