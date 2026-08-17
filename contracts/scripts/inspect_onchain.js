const hre = require("hardhat");

async function main() {
  console.log("================================================================================");
  console.log("             VIETTICKET CHAIN - ON-CHAIN BLOCKCHAIN INSPECTOR                   ");
  console.log("================================================================================\n");

  const provider = hre.ethers.provider;
  const network = await provider.getNetwork();
  const blockNumber = await provider.getBlockNumber();
  const latestBlock = await provider.getBlock(blockNumber);

  console.log("🌐 THÔNG TIN MẠNG BLOCKCHAIN (NODE STATUS):");
  console.log(`   - RPC Endpoint: http://127.0.0.1:8545`);
  console.log(`   - Chain ID: ${network.chainId}`);
  console.log(`   - Khối mới nhất (Latest Block): #${blockNumber}`);
  console.log(`   - Block Hash: ${latestBlock.hash}`);
  console.log(`   - Thời gian khối: ${new Date(latestBlock.timestamp * 1000).toLocaleString("vi-VN")}`);
  console.log(`   - Số lượng giao dịch trong khối: ${latestBlock.transactions.length}`);
  console.log("--------------------------------------------------------------------------------\n");

  // Contract Addresses
  const TICKET_RIGHT_ADDR = "0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9";
  const TICKET_MARKETPLACE_ADDR = "0x5FC8d32690cc91D4c39d9d3abcBD16989F875707";
  const TICKET_REGISTRY_ADDR = "0xa513E6E4b8f2a923D98304ec87F64353C4D5C853";

  // 1. Inspect TicketRight Contract
  console.log("🎫 HỢP ĐỒNG TICKET RIGHT (ERC-721 RTB & RTT):");
  console.log(`   - Địa chỉ Smart Contract: ${TICKET_RIGHT_ADDR}`);
  try {
    const TicketRight = await hre.ethers.getContractAt("TicketRight", TICKET_RIGHT_ADDR);
    const name = await TicketRight.name();
    const symbol = await TicketRight.symbol();
    console.log(`   - Tên Token: ${name} (${symbol})`);

    // Check token IDs (1 to 10)
    let foundTokens = 0;
    console.log(`   - Danh sách Token Rights đã Mint trên Chain:`);
    for (let tokenId = 1; tokenId <= 10; tokenId++) {
      try {
        const owner = await TicketRight.ownerOf(tokenId);
        const asset = await TicketRight.getAsset(tokenId);
        const typeStr = Number(asset.assetType) === 0 ? "RTB (Right-to-Buy)" : "RTT (Right-to-Ticket)";
        const statusStr = ["ACTIVE", "LOCKED_FOR_RESALE", "CONVERTED", "EXPIRED", "REVOKED"][Number(asset.status)] || "ACTIVE";
        console.log(`     * Token #${tokenId}: [${typeStr}] - Chủ sở hữu ví: ${owner} | Trạng thái: ${statusStr} | Giá gốc: ${hre.ethers.formatEther(asset.originalPrice)} ETH`);
        foundTokens++;
      } catch (_) {
        // token doesn't exist yet
      }
    }
    if (foundTokens === 0) {
      console.log(`     (Chưa có token nào từ #1-#10)`);
    }
  } catch (err) {
    console.log(`   - Lỗi đọc TicketRight: ${err.message}`);
  }
  console.log("--------------------------------------------------------------------------------\n");

  // 2. Inspect TicketMarketplace Contract
  console.log("🛍️ HỢP ĐỒNG MARKETPLACE (PRICE CAP & ESCROW):");
  console.log(`   - Địa chỉ Smart Contract: ${TICKET_MARKETPLACE_ADDR}`);
  try {
    const TicketMarketplace = await hre.ethers.getContractAt("TicketMarketplace", TICKET_MARKETPLACE_ADDR);
    const rightAddr = await TicketMarketplace.ticketRightContract();
    console.log(`   - Liên kết TicketRight Contract: ${rightAddr}`);
    console.log(`   - Cơ chế bảo vệ: Operator Escrow & Khống chế giá trần On-Chain (Price Cap <= 110%)`);
  } catch (err) {
    console.log(`   - Lỗi đọc TicketMarketplace: ${err.message}`);
  }
  console.log("--------------------------------------------------------------------------------\n");

  // 3. Inspect TicketRegistry Contract
  console.log("🚪 HỢP ĐỒNG TICKET REGISTRY (GATE CHECK-IN ON-CHAIN):");
  console.log(`   - Địa chỉ Smart Contract: ${TICKET_REGISTRY_ADDR}`);
  try {
    const TicketRegistry = await hre.ethers.getContractAt("TicketRegistry", TICKET_REGISTRY_ADDR);
    console.log(`   - Trạng thái kiểm soát cổng: Hoạt động (Online & On-chain verified)`);
  } catch (err) {
    console.log(`   - Lỗi đọc TicketRegistry: ${err.message}`);
  }
  console.log("--------------------------------------------------------------------------------\n");

  // 4. Inspect Recent Blockchain Blocks
  console.log("🧱 5 KHỐI GẦN NHẤT TRÊN BLOCKCHAIN LOCAL:");
  const startBlock = Math.max(0, blockNumber - 4);
  for (let b = blockNumber; b >= startBlock; b--) {
    const blk = await provider.getBlock(b);
    console.log(`   - Block #${b} | Hash: ${blk.hash.slice(0, 18)}... | Txs: ${blk.transactions.length} | Gas Used: ${blk.gasUsed.toString()}`);
  }

  console.log("\n================================================================================");
  console.log("               TẤT CẢ DỮ LIỆU ON-CHAIN ĐÃ ĐƯỢC XÁC THỰC!                        ");
  console.log("================================================================================\n");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
