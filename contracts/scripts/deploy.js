const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("==========================================");
  console.log("Deploying VietTicket Contracts with account:", deployer.address);
  console.log("==========================================");

  // 1. Deploy TicketRight
  const TicketRight = await hre.ethers.getContractFactory("TicketRight");
  const ticketRight = await TicketRight.deploy(deployer.address);
  await ticketRight.waitForDeployment();
  const ticketRightAddress = await ticketRight.getAddress();
  console.log(" TicketRight deployed to:", ticketRightAddress);

  // 2. Deploy TicketMarketplace
  const TicketMarketplace = await hre.ethers.getContractFactory("TicketMarketplace");
  const ticketMarketplace = await TicketMarketplace.deploy(deployer.address, ticketRightAddress);
  await ticketMarketplace.waitForDeployment();
  const ticketMarketplaceAddress = await ticketMarketplace.getAddress();
  console.log(" TicketMarketplace deployed to:", ticketMarketplaceAddress);

  // Grant OPERATOR_ROLE in TicketRight to Marketplace
  const OPERATOR_ROLE = await ticketRight.OPERATOR_ROLE();
  await ticketRight.grantRole(OPERATOR_ROLE, ticketMarketplaceAddress);
  console.log(" Granted OPERATOR_ROLE to TicketMarketplace contract");

  // 3. Deploy TicketRegistry
  const TicketRegistry = await hre.ethers.getContractFactory("TicketRegistry");
  const ticketRegistry = await TicketRegistry.deploy(deployer.address);
  await ticketRegistry.waitForDeployment();
  const ticketRegistryAddress = await ticketRegistry.getAddress();
  console.log(" TicketRegistry deployed to:", ticketRegistryAddress);

  console.log("==========================================");
  console.log("Deployment Complete!");
  console.log("Copy these addresses to your backend .env file:");
  console.log(`TICKET_RIGHT_CONTRACT_ADDRESS=${ticketRightAddress}`);
  console.log(`TICKET_MARKETPLACE_CONTRACT_ADDRESS=${ticketMarketplaceAddress}`);
  console.log(`TICKET_REGISTRY_CONTRACT_ADDRESS=${ticketRegistryAddress}`);
  console.log("==========================================");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
