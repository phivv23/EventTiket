const hre = require("hardhat");
const path = require("node:path");
const fs = require("node:fs");
const { verifyReleaseManifest } = require("./lib/releaseManifest");

function eventFrom(receipt, contract, name) {
  for (const log of receipt.logs) {
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === name) return parsed;
    } catch (_) {}
  }
  throw new Error(`Missing ${name} event`);
}

async function main() {
  const manifestPath = path.resolve(process.env.DEPLOYMENT_MANIFEST_PATH || "");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  verifyReleaseManifest(manifest);
  if (manifest.releaseId !== process.env.EXPECTED_RELEASE_ID) throw new Error("M5 canary release ID mismatch");
  const [operator] = await hre.ethers.getSigners();
  const right = await hre.ethers.getContractAt("TicketRight", manifest.contracts.TicketRight.address, operator);
  const marketplace = await hre.ethers.getContractAt("TicketMarketplace", manifest.contracts.TicketMarketplace.address, operator);
  const canaryId = process.env.M5_CANARY_ID || `M5-FUJI-${Date.now()}`;
  const operationKey = hre.ethers.keccak256(hre.ethers.toUtf8Bytes(`M5:${canaryId}`));
  const buyer = hre.ethers.Wallet.createRandom().address;
  const latest = await hre.ethers.provider.getBlock("latest");
  const originalPrice = 100000n * 10n ** 12n;
  const listingPrice = 110000n * 10n ** 12n;

  const mintTx = await right.mintRTBWithOperationKey(
    operationKey, operator.address, hre.ethers.encodeBytes32String("m5-canary"),
    hre.ethers.encodeBytes32String("resale"), originalPrice, latest.timestamp + 86400, "ipfs://m5-canary-rtb"
  );
  const mintReceipt = await mintTx.wait(2);
  const rtbTokenId = eventFrom(mintReceipt, right, "RTBMintedForOperation").args.tokenId;
  const convertTx = await right.convertRTBToRTT(rtbTokenId, "ipfs://m5-canary-rtt");
  const convertReceipt = await convertTx.wait(2);
  const rttTokenId = eventFrom(convertReceipt, right, "RTBConverted").args.rttTokenId;
  const listTx = await marketplace.operatorListAsset(operator.address, rttTokenId, listingPrice, 11000);
  const listReceipt = await listTx.wait(2);
  const chainListingId = eventFrom(listReceipt, marketplace, "Listed").args.listingId;
  const saleTx = await marketplace.executeOperatorSale(chainListingId, buyer, 7500n * 10n ** 12n);
  const saleReceipt = await saleTx.wait(2);

  if ((await right.ownerOf(rttTokenId)).toLowerCase() !== buyer.toLowerCase()) throw new Error("Canary buyer ownership mismatch");
  if ((await marketplace.listings(chainListingId)).isActive) throw new Error("Canary listing remained active");
  console.log(JSON.stringify({
    canaryId,
    releaseId: manifest.releaseId,
    rtbTokenId: Number(rtbTokenId),
    rttTokenId: Number(rttTokenId),
    chainListingId: Number(chainListingId),
    buyer,
    transactions: { mint: mintTx.hash, convert: convertTx.hash, list: listTx.hash, sale: saleTx.hash },
    confirmations: 2,
  }, null, 2));
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
