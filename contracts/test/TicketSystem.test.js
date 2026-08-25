const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("VietTicket Chain critical invariants", function () {
  let ticketRight, ticketMarketplace, ticketRegistry;
  let owner, seller, buyer, gateStaff, outsider;
  const eventId = ethers.encodeBytes32String("evt-01");
  const categoryId = ethers.encodeBytes32String("cat-vip");
  const originalPrice = ethers.parseEther("0.1");

  async function mintRTB(recipient = seller) {
    const expiresAt = (await ethers.provider.getBlock("latest")).timestamp + 86400;
    await ticketRight.mintRTB(recipient.address, eventId, categoryId, originalPrice, expiresAt, "ipfs://opaque-rtb");
    return 1n;
  }

  async function mintRTT() {
    await mintRTB();
    await ticketRight.connect(seller).convertRTBToRTT(1, "ipfs://opaque-rtt");
    return 2n;
  }

  beforeEach(async function () {
    [owner, seller, buyer, gateStaff, outsider] = await ethers.getSigners();
    const TicketRight = await ethers.getContractFactory("TicketRight");
    ticketRight = await TicketRight.deploy(owner.address);
    const TicketMarketplace = await ethers.getContractFactory("TicketMarketplace");
    ticketMarketplace = await TicketMarketplace.deploy(owner.address, await ticketRight.getAddress());
    await ticketRight.grantRole(await ticketRight.MARKETPLACE_ROLE(), await ticketMarketplace.getAddress());
    const TicketRegistry = await ethers.getContractFactory("TicketRegistry");
    ticketRegistry = await TicketRegistry.deploy(owner.address);
    await ticketRegistry.grantRole(await ticketRegistry.GATE_STAFF_ROLE(), gateStaff.address);
  });

  it("keeps exactly one owner when a right is transferred", async function () {
    await mintRTB();
    await ticketRight.connect(seller).transferFrom(seller.address, buyer.address, 1);
    expect(await ticketRight.ownerOf(1)).to.equal(buyer.address);
    expect(await ticketRight.balanceOf(seller.address)).to.equal(0);
    expect(await ticketRight.balanceOf(buyer.address)).to.equal(1);
  });

  it("burns an RTB permanently when converting it to an RTT", async function () {
    await mintRTT();
    await expect(ticketRight.ownerOf(1)).to.be.revertedWithCustomError(ticketRight, "ERC721NonexistentToken");
    expect(await ticketRight.ownerOf(2)).to.equal(seller.address);
    expect((await ticketRight.getAsset(1)).status).to.equal(2); // CONVERTED
    expect(await ticketRight.rtbToRttMapping(1)).to.equal(2);
    await expect(ticketRight.connect(seller).convertRTBToRTT(1, "ipfs://again"))
      .to.be.revertedWithCustomError(ticketRight, "ERC721NonexistentToken");
  });

  it("rejects resale prices above the configured 110% boundary", async function () {
    await mintRTT();
    await ticketRight.connect(seller).approve(await ticketMarketplace.getAddress(), 2);
    await expect(ticketMarketplace.connect(seller).listAsset(2, ethers.parseEther("0.110000000000000001"), 11000))
      .to.be.revertedWith("Price exceeds allowed cap");
  });

  it("accepts a resale price exactly at the 110% boundary", async function () {
    await mintRTT();
    await ticketRight.connect(seller).approve(await ticketMarketplace.getAddress(), 2);
    await expect(ticketMarketplace.connect(seller).listAsset(2, ethers.parseEther("0.11"), 11000))
      .to.emit(ticketMarketplace, "Listed");
  });

  it("lets only the operator escrow a custodial seller asset for backend-driven resale", async function () {
    await mintRTT();
    await expect(ticketRight.operatorTransferFrom(seller.address, owner.address, 2, 1))
      .to.be.revertedWithCustomError(ticketRight, "AccessControlUnauthorizedAccount");
    await expect(ticketMarketplace.connect(outsider).operatorListAsset(seller.address, 2, ethers.parseEther("0.11"), 11000))
      .to.be.revertedWithCustomError(ticketMarketplace, "AccessControlUnauthorizedAccount");
    await expect(ticketMarketplace.operatorListAsset(seller.address, 2, ethers.parseEther("0.11"), 11000))
      .to.emit(ticketMarketplace, "Listed")
      .withArgs(1, 2, seller.address, ethers.parseEther("0.11"));
    expect(await ticketRight.ownerOf(2)).to.equal(await ticketMarketplace.getAddress());
    expect((await ticketRight.getAsset(2)).status).to.equal(1); // LISTED
  });

  it("does not let a seller bypass the platform cap with a caller-supplied multiplier", async function () {
    await mintRTT();
    await ticketRight.connect(seller).approve(await ticketMarketplace.getAddress(), 2);
    await expect(ticketMarketplace.connect(seller).listAsset(2, ethers.parseEther("0.2"), 20000))
      .to.be.revertedWith("Multiplier exceeds platform cap");
  });

  it("prevents a revoked right from being listed", async function () {
    await mintRTT();
    await ticketRight.setAssetStatus(2, 4); // REVOKED
    await ticketRight.connect(seller).approve(await ticketMarketplace.getAddress(), 2);
    await expect(ticketMarketplace.connect(seller).listAsset(2, originalPrice, 11000))
      .to.be.revertedWith("Asset not in active state");
  });

  it("rejects duplicate registration and a second gate scan", async function () {
    const ticketHash = ethers.keccak256(ethers.toUtf8Bytes("opaque-ticket-commitment"));
    await ticketRegistry.registerTicket(ticketHash, eventId, 2);
    await expect(ticketRegistry.registerTicket(ticketHash, eventId, 2)).to.be.revertedWith("Ticket already registered");
    await ticketRegistry.connect(gateStaff).markTicketUsed(ticketHash);
    await expect(ticketRegistry.connect(gateStaff).markTicketUsed(ticketHash)).to.be.revertedWith("Ticket is not in active state");
  });

  it("restricts privileged operations by role", async function () {
    const expiresAt = (await ethers.provider.getBlock("latest")).timestamp + 86400;
    await expect(ticketRight.connect(outsider).mintRTB(outsider.address, eventId, categoryId, originalPrice, expiresAt, "ipfs://x"))
      .to.be.revertedWithCustomError(ticketRight, "AccessControlUnauthorizedAccount");
    await expect(ticketRight.connect(outsider).setAssetStatus(1, 2))
      .to.be.revertedWithCustomError(ticketRight, "AccessControlUnauthorizedAccount");
    await expect(ticketMarketplace.connect(outsider).executeOperatorSale(1, buyer.address, 0))
      .to.be.revertedWithCustomError(ticketMarketplace, "AccessControlUnauthorizedAccount");
    await expect(ticketRegistry.connect(outsider).registerTicket(ethers.ZeroHash, eventId, 2))
      .to.be.revertedWithCustomError(ticketRegistry, "AccessControlUnauthorizedAccount");
  });

  it("limits scanner staff to check-in and denies administrative operations", async function () {
    const ticketHash = ethers.keccak256(ethers.toUtf8Bytes("ticket-for-gate"));
    await ticketRegistry.registerTicket(ticketHash, eventId, 2);
    await expect(ticketRegistry.connect(gateStaff).markTicketUsed(ticketHash)).to.emit(ticketRegistry, "TicketCheckedIn");
    await expect(ticketRegistry.connect(gateStaff).revokeTicket(ticketHash, "tamper"))
      .to.be.revertedWithCustomError(ticketRegistry, "AccessControlUnauthorizedAccount");
    await expect(ticketMarketplace.connect(gateStaff).executeOperatorSale(1, buyer.address, 0))
      .to.be.revertedWithCustomError(ticketMarketplace, "AccessControlUnauthorizedAccount");
  });

  it("settles an operator sale once and preserves fee/royalty accounting input", async function () {
    await mintRTT();
    await ticketRight.connect(seller).approve(await ticketMarketplace.getAddress(), 2);
    await ticketMarketplace.connect(seller).listAsset(2, ethers.parseEther("0.108"), 11000);
    const feeAndRoyaltyAmount = ethers.parseEther("0.008");
    await expect(ticketMarketplace.executeOperatorSale(1, buyer.address, feeAndRoyaltyAmount))
      .to.emit(ticketMarketplace, "SaleExecuted")
      .withArgs(1, 2, seller.address, buyer.address, ethers.parseEther("0.108"), feeAndRoyaltyAmount);
    expect(await ticketRight.ownerOf(2)).to.equal(buyer.address);
    await expect(ticketMarketplace.executeOperatorSale(1, outsider.address, feeAndRoyaltyAmount))
      .to.be.revertedWith("Listing is not active");
  });

  it("stores only opaque identifiers and commitments in ticket records", async function () {
    const ticketHash = ethers.keccak256(ethers.toUtf8Bytes("randomized-ticket-secret"));
    await ticketRegistry.registerTicket(ticketHash, eventId, 2);
    const record = await ticketRegistry.getTicketRecord(ticketHash);
    expect(record.ticketHash).to.equal(ticketHash);
    expect(record.eventId).to.equal(eventId);
    expect(record.rttTokenId).to.equal(2);
    expect(record.length).to.equal(6);
  });

  it("replays the same RTB mint operation without creating a second token", async function () {
    const operationKey = ethers.keccak256(ethers.toUtf8Bytes("MINT_RTB:rtb-123"));
    const expiresAt = (await ethers.provider.getBlock("latest")).timestamp + 86400;
    await ticketRight.mintRTBWithOperationKey(
      operationKey, seller.address, eventId, categoryId, originalPrice, expiresAt, "ipfs://opaque-rtb"
    );
    await ticketRight.mintRTBWithOperationKey(
      operationKey, seller.address, eventId, categoryId, originalPrice, expiresAt, "ipfs://opaque-rtb"
    );
    expect(await ticketRight.tokenByOperationKey(operationKey)).to.equal(1);
    expect(await ticketRight.balanceOf(seller.address)).to.equal(1);
  });

  it("rejects reuse of an RTB operation key with different mint data", async function () {
    const operationKey = ethers.keccak256(ethers.toUtf8Bytes("MINT_RTB:rtb-456"));
    const expiresAt = (await ethers.provider.getBlock("latest")).timestamp + 86400;
    await ticketRight.mintRTBWithOperationKey(
      operationKey, seller.address, eventId, categoryId, originalPrice, expiresAt, "ipfs://opaque-rtb"
    );
    await expect(ticketRight.mintRTBWithOperationKey(
      operationKey, buyer.address, eventId, categoryId, originalPrice, expiresAt, "ipfs://opaque-rtb"
    )).to.be.revertedWith("Operation key payload mismatch");
  });
});
