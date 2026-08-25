const hre = require("hardhat");
const path = require("path");
const { buildReleaseManifest, writeImmutableManifest } = require("./lib/releaseManifest");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const relayerAddress = process.env.RELAYER_SIGNER_ADDRESS || deployer.address;
  const network = await hre.ethers.provider.getNetwork();

  console.log("================================================================================");
  console.log("       VIETTICKET CHAIN - PUBLIC TESTNET AUTOMATED DEPLOYMENT                   ");
  console.log("================================================================================");
  console.log(`🌐 Network: ${hre.network.name} (Chain ID: ${network.chainId})`);
  console.log(`👤 Deployer Account: ${deployer.address}`);

  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log(`💰 Deployer Balance: ${hre.ethers.formatEther(balance)} ETH / AVAX / POL`);

  if (balance === 0n && hre.network.name !== "localhost" && hre.network.name !== "hardhat") {
    console.warn("⚠️ Cảnh báo: Số dư ví deployer bằng 0. Vui lòng nhận Faucet testnet trước khi deploy!");
  }

  // 1. Deploy TicketRight
  console.log("\n1. Đang triển khai TicketRight.sol (ERC-721)...");
  const TicketRight = await hre.ethers.getContractFactory("TicketRight");
  const ticketRight = await TicketRight.deploy(deployer.address);
  await ticketRight.waitForDeployment();
  const ticketRightAddress = await ticketRight.getAddress();
  console.log(`   ✅ TicketRight deployed at: ${ticketRightAddress}`);

  // 2. Deploy TicketMarketplace
  console.log("\n2. Đang triển khai TicketMarketplace.sol (Resale & Escrow)...");
  const TicketMarketplace = await hre.ethers.getContractFactory("TicketMarketplace");
  const ticketMarketplace = await TicketMarketplace.deploy(deployer.address, ticketRightAddress);
  await ticketMarketplace.waitForDeployment();
  const ticketMarketplaceAddress = await ticketMarketplace.getAddress();
  console.log(`   ✅ TicketMarketplace deployed at: ${ticketMarketplaceAddress}`);

  // Only the marketplace contract can perform operator escrow transfers.
  const MARKETPLACE_ROLE = await ticketRight.MARKETPLACE_ROLE();
  const tx = await ticketRight.grantRole(MARKETPLACE_ROLE, ticketMarketplaceAddress);
  await tx.wait(1);
  console.log(`   ✅ Đã cấp quyền MARKETPLACE_ROLE cho TicketMarketplace`);

  // 3. Deploy TicketRegistry
  console.log("\n3. Đang triển khai TicketRegistry.sol (Gate Check-in)...");
  const TicketRegistry = await hre.ethers.getContractFactory("TicketRegistry");
  const ticketRegistry = await TicketRegistry.deploy(deployer.address);
  await ticketRegistry.waitForDeployment();
  const ticketRegistryAddress = await ticketRegistry.getAddress();
  console.log(`   ✅ TicketRegistry deployed at: ${ticketRegistryAddress}`);

  if (relayerAddress.toLowerCase() !== deployer.address.toLowerCase()) {
    await (await ticketRight.grantRole(await ticketRight.MINTER_ROLE(), relayerAddress)).wait(1);
    await (await ticketRight.grantRole(await ticketRight.OPERATOR_ROLE(), relayerAddress)).wait(1);
    await (await ticketMarketplace.grantRole(await ticketMarketplace.OPERATOR_ROLE(), relayerAddress)).wait(1);
    await (await ticketRegistry.grantRole(await ticketRegistry.REGISTRAR_ROLE(), relayerAddress)).wait(1);
    await (await ticketRegistry.grantRole(await ticketRegistry.GATE_STAFF_ROLE(), relayerAddress)).wait(1);
    console.log(`   ✅ Granted least-required delivery roles to relayer ${relayerAddress}`);
  }

  console.log("\n================================================================================");
  console.log("                      DEPLOYMENT HOÀN TẤT THÀNH CÔNG!                           ");
  console.log("================================================================================");
  console.log(`TICKET_RIGHT_CONTRACT_ADDRESS=${ticketRightAddress}`);
  console.log(`TICKET_MARKETPLACE_CONTRACT_ADDRESS=${ticketMarketplaceAddress}`);
  console.log(`TICKET_REGISTRY_CONTRACT_ADDRESS=${ticketRegistryAddress}`);
  console.log("================================================================================\n");

  const [rightArtifact, marketplaceArtifact, registryArtifact] = await Promise.all([
    hre.artifacts.readArtifact("TicketRight"),
    hre.artifacts.readArtifact("TicketMarketplace"),
    hre.artifacts.readArtifact("TicketRegistry"),
  ]);
  const roleChecks = await Promise.all([
    ticketRight.hasRole(await ticketRight.MINTER_ROLE(), relayerAddress),
    ticketRight.hasRole(await ticketRight.OPERATOR_ROLE(), relayerAddress),
    ticketMarketplace.hasRole(await ticketMarketplace.OPERATOR_ROLE(), relayerAddress),
    ticketRegistry.hasRole(await ticketRegistry.REGISTRAR_ROLE(), relayerAddress),
    ticketRegistry.hasRole(await ticketRegistry.GATE_STAFF_ROLE(), relayerAddress),
    ticketRight.hasRole(await ticketRight.MARKETPLACE_ROLE(), ticketMarketplaceAddress),
  ]);
  if (roleChecks.some((granted) => !granted)) throw new Error("Relayer role verification failed");
  const [rightTx, marketplaceTx, registryTx] = [
    ticketRight.deploymentTransaction(), ticketMarketplace.deploymentTransaction(), ticketRegistry.deploymentTransaction(),
  ];
  const [rightReceipt, marketplaceReceipt, registryReceipt] = await Promise.all([
    rightTx.wait(1), marketplaceTx.wait(1), registryTx.wait(1),
  ]);
  const manifest = await buildReleaseManifest({
    network: hre.network.name,
    chainId: Number(network.chainId),
    deployer: deployer.address,
    provider: hre.ethers.provider,
    roles: {
      defaultAdmin: deployer.address,
      TicketRight: { MINTER_ROLE: [relayerAddress], OPERATOR_ROLE: [relayerAddress], MARKETPLACE_ROLE: [ticketMarketplaceAddress] },
      TicketMarketplace: { OPERATOR_ROLE: [relayerAddress] },
      TicketRegistry: { REGISTRAR_ROLE: [relayerAddress], GATE_STAFF_ROLE: [relayerAddress] },
    },
    contracts: {
      TicketRight: { address: ticketRightAddress, abi: rightArtifact.abi, deploymentBlock: rightReceipt.blockNumber, deploymentTxHash: rightTx.hash },
      TicketMarketplace: { address: ticketMarketplaceAddress, abi: marketplaceArtifact.abi, deploymentBlock: marketplaceReceipt.blockNumber, deploymentTxHash: marketplaceTx.hash },
      TicketRegistry: { address: ticketRegistryAddress, abi: registryArtifact.abi, deploymentBlock: registryReceipt.blockNumber, deploymentTxHash: registryTx.hash },
    },
  });
  const manifestName = `${hre.network.name}-${manifest.releaseId}.json`;
  const manifestPath = path.resolve(__dirname, "../deployments", manifestName);
  writeImmutableManifest(manifestPath, manifest);
  console.log(`EXPECTED_RELEASE_ID=${manifest.releaseId}`);
  console.log(`DEPLOYMENT_MANIFEST_PATH=contracts/deployments/${manifestName}`);
}

main().catch((err) => {
  console.error("❌ Deployment failed:", err);
  process.exitCode = 1;
});
