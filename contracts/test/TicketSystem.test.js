const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("VietTicket Chain Smart Contracts", function () {
  let TicketRight, ticketRight;
  let TicketMarketplace, ticketMarketplace;
  let TicketRegistry, ticketRegistry;
  let owner, seller, buyer, gateStaff;

  const eventId = ethers.encodeBytes32String("evt-01");
  const categoryId = ethers.encodeBytes32String("cat-vip");
  const originalPrice = ethers.parseEther("0.1"); // 0.1 ETH / simulated value

  beforeEach(async function () {
    [owner, seller, buyer, gateStaff] = await ethers.getSigners();

    // 1. Deploy TicketRight
    TicketRight = await ethers.getContractFactory("TicketRight");
    ticketRight = await TicketRight.deploy(owner.address);
    await ticketRight.waitForDeployment();

    // 2. Deploy TicketMarketplace
    TicketMarketplace = await ethers.getContractFactory("TicketMarketplace");
    ticketMarketplace = await TicketMarketplace.deploy(owner.address, await ticketRight.getAddress());
    await ticketMarketplace.waitForDeployment();

    // Grant Operator Role
    const OPERATOR_ROLE = await ticketRight.OPERATOR_ROLE();
    await ticketRight.grantRole(OPERATOR_ROLE, await ticketMarketplace.getAddress());

    // 3. Deploy TicketRegistry
    TicketRegistry = await ethers.getContractFactory("TicketRegistry");
    ticketRegistry = await TicketRegistry.deploy(owner.address);
    await ticketRegistry.waitForDeployment();

    const GATE_STAFF_ROLE = await ticketRegistry.GATE_STAFF_ROLE();
    await ticketRegistry.grantRole(GATE_STAFF_ROLE, gateStaff.address);
  });

  it("Should mint RTB, convert RTB to RTT, and enforce lifecycle", async function () {
    const expiresAt = Math.floor(Date.now() / 1000) + 86400; // +1 day
    const tokenURI = "https://api.vietticket.vn/metadata/rtb/1";

    // 1. Mint RTB to seller
    await expect(ticketRight.mintRTB(seller.address, eventId, categoryId, originalPrice, expiresAt, tokenURI))
      .to.emit(ticketRight, "RTBMinted");

    expect(await ticketRight.ownerOf(1)).to.equal(seller.address);

    const asset = await ticketRight.getAsset(1);
    expect(asset.assetType).to.equal(0); // RTB
    expect(asset.originalPrice).to.equal(originalPrice);

    // 2. Convert RTB to RTT
    const rttURI = "https://api.vietticket.vn/metadata/rtt/2";
    await expect(ticketRight.connect(seller).convertRTBToRTT(1, rttURI))
      .to.emit(ticketRight, "RTBConverted")
      .withArgs(1, 2, seller.address);

    // RTB #1 burned, RTT #2 minted
    await expect(ticketRight.ownerOf(1)).to.be.revertedWithCustomError(ticketRight, "ERC721NonexistentToken");
    expect(await ticketRight.ownerOf(2)).to.equal(seller.address);

    const rttAsset = await ticketRight.getAsset(2);
    expect(rttAsset.assetType).to.equal(1); // RTT
  });

  it("Should enforce on-chain Price Cap when listing on Marketplace", async function () {
    const expiresAt = Math.floor(Date.now() / 1000) + 86400;
    await ticketRight.mintRTB(seller.address, eventId, categoryId, originalPrice, expiresAt, "uri");
    await ticketRight.connect(seller).convertRTBToRTT(1, "uri");

    // Approve marketplace
    await ticketRight.connect(seller).approve(await ticketMarketplace.getAddress(), 2);

    // Try to list higher than 110% (maxMultiplier = 11000 bps)
    const tooHighPrice = ethers.parseEther("0.12"); // 120%
    await expect(
      ticketMarketplace.connect(seller).listAsset(2, tooHighPrice, 11000)
    ).to.be.revertedWith("Price exceeds allowed cap");

    // List at valid 108% price
    const validPrice = ethers.parseEther("0.108");
    await expect(
      ticketMarketplace.connect(seller).listAsset(2, validPrice, 11000)
    ).to.emit(ticketMarketplace, "Listed");

    expect(await ticketRight.ownerOf(2)).to.equal(await ticketMarketplace.getAddress());
  });

  it("Should register and mark ticket USED at the gate registry", async function () {
    const ticketHash = ethers.keccak256(ethers.toUtf8Bytes("TCK-MYDINH-SEAT-A01-RANDOM"));

    // Register ticket
    await ticketRegistry.registerTicket(ticketHash, eventId, 2);
    expect(await ticketRegistry.getTicketStatus(ticketHash)).to.equal(1); // ACTIVE

    // Gate Staff scans ticket
    await ticketRegistry.connect(gateStaff).markTicketUsed(ticketHash);
    expect(await ticketRegistry.getTicketStatus(ticketHash)).to.equal(2); // USED

    // Double scan should fail
    await expect(
      ticketRegistry.connect(gateStaff).markTicketUsed(ticketHash)
    ).to.be.revertedWith("Ticket is not in active state");
  });
});
