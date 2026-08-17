const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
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

  // Grant OPERATOR_ROLE in TicketRight to Marketplace
  const OPERATOR_ROLE = await ticketRight.OPERATOR_ROLE();
  const tx = await ticketRight.grantRole(OPERATOR_ROLE, ticketMarketplaceAddress);
  await tx.wait(1);
  console.log(`   ✅ Đã cấp quyền OPERATOR_ROLE cho TicketMarketplace`);

  // 3. Deploy TicketRegistry
  console.log("\n3. Đang triển khai TicketRegistry.sol (Gate Check-in)...");
  const TicketRegistry = await hre.ethers.getContractFactory("TicketRegistry");
  const ticketRegistry = await TicketRegistry.deploy(deployer.address);
  await ticketRegistry.waitForDeployment();
  const ticketRegistryAddress = await ticketRegistry.getAddress();
  console.log(`   ✅ TicketRegistry deployed at: ${ticketRegistryAddress}`);

  console.log("\n================================================================================");
  console.log("                      DEPLOYMENT HOÀN TẤT THÀNH CÔNG!                           ");
  console.log("================================================================================");
  console.log(`TICKET_RIGHT_CONTRACT_ADDRESS=${ticketRightAddress}`);
  console.log(`TICKET_MARKETPLACE_CONTRACT_ADDRESS=${ticketMarketplaceAddress}`);
  console.log(`TICKET_REGISTRY_CONTRACT_ADDRESS=${ticketRegistryAddress}`);
  console.log("================================================================================\n");

  // Write deployment manifest artifact
  const manifest = {
    network: hre.network.name,
    chainId: Number(network.chainId),
    deployedAt: new Date().toISOString(),
    deployer: deployer.address,
    contracts: {
      TicketRight: ticketRightAddress,
      TicketMarketplace: ticketMarketplaceAddress,
      TicketRegistry: ticketRegistryAddress,
    },
  };

  const manifestPath = path.resolve(__dirname, `../deployments/${hre.network.name}.json`);
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`💾 Đã lưu cấu hình triển khai vào: contracts/deployments/${hre.network.name}.json`);
}

main().catch((err) => {
  console.error("❌ Deployment failed:", err);
  process.exitCode = 1;
});
