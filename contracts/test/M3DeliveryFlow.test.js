const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("M3 local-chain delivery flow", function () {
  it("mints idempotently, converts, assigns and checks in without duplicate assets", async function () {
    const [operator, buyer] = await ethers.getSigners();
    const Right = await ethers.getContractFactory("TicketRight");
    const right = await Right.deploy(operator.address);
    const Registry = await ethers.getContractFactory("TicketRegistry");
    const registry = await Registry.deploy(operator.address);
    const operationKey = ethers.keccak256(ethers.toUtf8Bytes("MINT_RTB:outbox-123"));
    const eventId = ethers.encodeBytes32String("event-1");
    const categoryId = ethers.encodeBytes32String("vip");
    const expiresAt = (await ethers.provider.getBlock("latest")).timestamp + 3600;

    await right.mintRTBWithOperationKey(operationKey, buyer.address, eventId, categoryId, 1000n, expiresAt, "ipfs://rtb");
    const rtbTokenId = await right.tokenByOperationKey(operationKey);
    expect(rtbTokenId).to.equal(1n);

    // Simulates a worker crash before persisting the first broadcast result.
    expect(await right.mintRTBWithOperationKey.staticCall(operationKey, buyer.address, eventId, categoryId, 1000n, expiresAt, "ipfs://rtb")).to.equal(rtbTokenId);
    await right.mintRTBWithOperationKey(operationKey, buyer.address, eventId, categoryId, 1000n, expiresAt, "ipfs://rtb");
    expect(await right.tokenByOperationKey(operationKey)).to.equal(rtbTokenId);

    await right.connect(buyer).convertRTBToRTT(rtbTokenId, "ipfs://rtt");
    const rttTokenId = await right.rtbToRttMapping(rtbTokenId);
    expect(await right.ownerOf(rttTokenId)).to.equal(buyer.address);

    const ticketHash = ethers.keccak256(ethers.toUtf8Bytes("ticket-1"));
    await registry.registerTicket(ticketHash, eventId, rttTokenId);
    expect(await registry.getTicketStatus(ticketHash)).to.equal(1n);
    await registry.markTicketUsed(ticketHash);
    expect(await registry.getTicketStatus(ticketHash)).to.equal(2n);
    await expect(registry.markTicketUsed(ticketHash)).to.be.revertedWith("Ticket is not in active state");
  });
});
